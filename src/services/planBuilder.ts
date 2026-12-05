import { supabase } from './supabase';
import { getAveragePriceForPeriod } from '../utils/priceCalculator';
import { calculateFinalPrice } from '../hooks/usePricing';
import { findPlanVehicles, resolveCity, type PlanVehicle } from './planVehicles';

/**
 * « Monte ton Plan » (même logique que le site) : à partir d'un projet (ville, dates, nombre de
 * personnes, budget), propose des combinaisons logement + voiture avec chauffeur aux prix de réservation.
 */
export type PlanCity = { id: string; name: string; count: number };
export type PlanStay = {
  id: string;
  title: string;
  photos: string[];
  rating: number | null;
  reviewCount: number;
  maxGuests: number;
  bedrooms: number | null;
  locationLabel: string | null;
  total: number;
  nights: number;
  raw?: Record<string, any>;
};
export type PlanCar = PlanVehicle & { photos: string[] };
export type ProposedPlan = {
  key: 'budget' | 'balance' | 'comfort';
  label: string;
  hint: string;
  stay: PlanStay;
  car: PlanCar | null;
  total: number;
};

type QuoteFn = Parameters<typeof findPlanVehicles>[0]['quote'];
type Loc = { id: string; parent_id: string | null; type: string | null; name: string | null };

export async function listPlanCities(): Promise<PlanCity[]> {
  const [{ data: locs }, { data: props }] = await Promise.all([
    supabase.from('locations').select('id, parent_id, type, name'),
    supabase.from('properties').select('location_id').eq('is_active', true).eq('is_hidden', false),
  ]);
  const byId = new Map(((locs ?? []) as Loc[]).map((l) => [l.id, l]));
  const counts = new Map<string, number>();
  for (const p of (props ?? []) as { location_id: string | null }[]) {
    let l = p.location_id ? byId.get(p.location_id) : undefined;
    for (let i = 0; i < 5 && l && l.type !== 'city' && l.parent_id; i++) l = byId.get(l.parent_id);
    if (l?.type === 'city') counts.set(l.id, (counts.get(l.id) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ id, name: byId.get(id)?.name ?? '', count }))
    .filter((c) => c.name)
    .sort((a, b) => b.count - a.count);
}

/** Le lieu choisi (ville, commune ou quartier) et tout ce qu'il contient. */
async function areaOf(locationId: string): Promise<{ ids: string[]; name: string | null; type: string | null }> {
  const { data } = await supabase.from('locations').select('id, parent_id, type, name');
  const locs = (data ?? []) as Loc[];
  const self = locs.find((l) => l.id === locationId);
  const ids = new Set([locationId]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const l of locs) {
      if (l.parent_id && ids.has(l.parent_id) && !ids.has(l.id)) {
        ids.add(l.id);
        changed = true;
      }
    }
  }
  return { ids: [...ids], name: self?.name ?? null, type: self?.type ?? null };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Suggestion de destination (récente, populaire, lieu) → lieu AkwaHome. Null si inconnu (ex. lieu de la carte). */
export async function resolvePlanPlace(s: { id: string; text: string; type: string }): Promise<{ id: string; name: string } | null> {
  if (UUID.test(s.id) && ['city', 'commune', 'neighborhood'].includes(s.type)) return { id: s.id, name: s.text };
  const name = s.text.split(',')[0].trim();
  if (!name) return null;
  const { data } = await supabase.from('locations').select('id, name, type').ilike('name', name).limit(10);
  const rank = (t: string | null) => (t === 'city' ? 0 : t === 'commune' ? 1 : t === 'neighborhood' ? 2 : 3);
  const best = ((data ?? []) as { id: string; name: string; type: string | null }[]).sort((a, b) => rank(a.type) - rank(b.type))[0];
  return best && rank(best.type) < 3 ? { id: best.id, name: best.name } : null;
}

export function nightsBetween(checkIn: string, checkOut: string) {
  return Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000);
}

const PROPERTY_FIELDS_BASE =
  'id, title, price_per_night, max_guests, bedrooms, images, rating, review_count, location_label, property_type, ' +
  'cleaning_fee, service_fee, taxes, free_cleaning_min_days, minimum_nights, discount_enabled, discount_min_nights, ' +
  'discount_percentage, long_stay_discount_enabled, long_stay_discount_min_nights, long_stay_discount_percentage, ' +
  'property_photos(url, display_order, is_main)';
const PROPERTY_FIELDS = 'location_id, ' + PROPERTY_FIELDS_BASE;

async function stayTotal(p: Record<string, any>, checkIn: string, checkOut: string, nights: number) {
  const avg = await getAveragePriceForPeriod(p.id, checkIn, checkOut, Number(p.price_per_night) || 0);
  const r = calculateFinalPrice(
    avg,
    nights,
    { enabled: !!p.discount_enabled, minNights: p.discount_min_nights ?? null, percentage: p.discount_percentage ?? null },
    { cleaning_fee: p.cleaning_fee, service_fee: p.service_fee, taxes: p.taxes, free_cleaning_min_days: p.free_cleaning_min_days },
    p.long_stay_discount_enabled
      ? { enabled: true, minNights: p.long_stay_discount_min_nights ?? null, percentage: p.long_stay_discount_percentage ?? null }
      : undefined,
    'property',
    'XOF',
    false,
  );
  return Math.round(r.finalTotal);
}

async function isAvailable(propertyId: string, checkIn: string, checkOut: string) {
  const { data, error } = await supabase.rpc('get_unavailable_dates', { property_id_param: propertyId });
  if (error) return false;
  return !((data ?? []) as { start_date: string; end_date: string }[]).some(
    (r) => checkIn < String(r.end_date).slice(0, 10) && checkOut > String(r.start_date).slice(0, 10),
  );
}

/** Toutes les photos, sans doublon ni vide (tables de photos + colonne images). */
export function mergePhotos(...lists: (string[] | null | undefined)[]) {
  const out: string[] = [];
  for (const l of lists) for (const u of l ?? []) if (u && typeof u === 'string' && !out.includes(u)) out.push(u);
  return out;
}

async function toStay(p: Record<string, any>, checkIn: string, checkOut: string, nights: number): Promise<PlanStay | null> {
  if (!(await isAvailable(p.id, checkIn, checkOut))) return null;
  const photos = mergePhotos(
    [...((p.property_photos ?? []) as { url: string; display_order: number | null; is_main: boolean | null }[])]
      .sort((a, b) => Number(!!b.is_main) - Number(!!a.is_main) || (a.display_order ?? 0) - (b.display_order ?? 0))
      .map((x) => x.url),
    p.images,
  );
  return {
    id: p.id,
    title: p.title,
    photos,
    rating: p.rating ?? null,
    reviewCount: p.review_count ?? 0,
    maxGuests: p.max_guests,
    bedrooms: p.bedrooms ?? null,
    locationLabel: p.location_label ?? null,
    total: await stayTotal(p, checkIn, checkOut, nights),
    nights,
    raw: p,
  };
}

async function carPhotos(ids: string[]) {
  const m = new Map<string, string[]>();
  if (!ids.length) return m;
  const { data } = await supabase
    .from('vehicle_photos')
    .select('vehicle_id, url, display_order')
    .in('vehicle_id', ids)
    .order('display_order', { ascending: true });
  for (const p of (data ?? []) as { vehicle_id: string; url: string }[]) m.set(p.vehicle_id, [...(m.get(p.vehicle_id) ?? []), p.url]);
  return m;
}

/** « Au groupe » : enregistre le Plan et renvoie son code à 4 chiffres. */
/** Prix réels de plusieurs logements pour des dates (null = plus libre à ces dates). */
export async function quoteStays(ids: string[], checkIn: string, checkOut: string): Promise<Map<string, PlanStay | null>> {
  const out = new Map<string, PlanStay | null>();
  const nights = nightsBetween(checkIn, checkOut);
  if (!ids.length || nights < 1) return out;
  const { data } = await supabase.from('properties').select(PROPERTY_FIELDS).in('id', ids);
  await Promise.all(
    ((data ?? []) as unknown as Record<string, any>[]).map(async (p) => {
      out.set(p.id, await toStay(p, checkIn, checkOut, nights).catch(() => null));
    }),
  );
  return out;
}

export async function createPlanShare(opts: { propertyId: string; vehicleId: string | null; checkIn: string; checkOut: string; guests: number }) {
  const { data, error } = await supabase.rpc('create_plan_share' as never, {
    p_property_id: opts.propertyId,
    p_vehicle_id: opts.vehicleId ?? null,
    p_check_in: opts.checkIn,
    p_check_out: opts.checkOut,
    p_guests: opts.guests,
  } as never);
  if (error || !data) throw error ?? new Error('no code');
  return String(data);
}

export type SharedPlan = {
  code: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  stay: PlanStay | null;
  stayTaken: boolean;
  car: PlanCar | null;
  vehicleId: string | null;
  groupCode: string | null;
  groupStatus: string | null;
  cityName: string | null;
};

/** Plan partagé : relu par son code, prix recalculés au jour. */
export async function loadSharedPlan(code: string, userId: string, quote: QuoteFn): Promise<SharedPlan | null> {
  const { data } = await supabase.rpc('get_plan_share' as never, { p_code: code } as never);
  const row = ((data ?? []) as {
    code: string; property_id: string; vehicle_id: string | null; check_in: string; check_out: string; guests: number;
    group_code: string | null; group_status: string | null;
  }[])[0];
  if (!row) return null;
  const nights = nightsBetween(row.check_in, row.check_out);
  const { data: prop } = await supabase.from('properties').select(PROPERTY_FIELDS).eq('id', row.property_id).maybeSingle();
  const p = prop as Record<string, any> | null;
  const [stay, car, city] = await Promise.all([
    p ? toStay(p, row.check_in, row.check_out, nights) : Promise.resolve(null),
    (async () => {
      if (!row.vehicle_id) return null;
      const list = await findPlanVehicles({
        propertyId: row.property_id,
        checkIn: row.check_in,
        checkOut: row.check_out,
        userId,
        quote,
        includeVehicleId: row.vehicle_id,
        limit: 30,
      });
      const v = list.find((x) => x.id === row.vehicle_id);
      if (!v) return null;
      const photos = await carPhotos([v.id]);
      return { ...v, photos: mergePhotos(photos.get(v.id), v.images, v.photo ? [v.photo] : []) } as PlanCar;
    })().catch(() => null),
    p?.location_id ? resolveCity(p.location_id) : Promise.resolve({ ids: [] as string[], name: null }),
  ]);
  return {
    code: row.code,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    stay,
    stayTaken: !!p && !stay,
    car,
    vehicleId: row.vehicle_id,
    groupCode: row.group_code,
    groupStatus: row.group_status,
    cityName: city.name,
  };
}

export async function buildPlans(opts: {
  cityId: string;
  checkIn: string;
  checkOut: string;
  people: number;
  budget: number;
  withCar: boolean;
  userId: string;
  quote: QuoteFn;
}): Promise<{ plans: ProposedPlan[]; stays: PlanStay[]; cars: PlanCar[]; cityName: string | null }> {
  const nights = nightsBetween(opts.checkIn, opts.checkOut);
  if (nights < 1) return { plans: [], stays: [], cars: [], cityName: null };
  // Ville : toute la ville. Commune ou quartier : ce coin-là (les voitures viennent de toute la ville).
  const [city, area] = await Promise.all([resolveCity(opts.cityId), areaOf(opts.cityId)]);
  const cityIds = area.type === 'city' || !area.type ? city.ids : area.ids;
  const cityName = area.type && area.type !== 'city' && area.name ? area.name : city.name;

  const staysPromise = (async () => {
    const { data } = await supabase
      .from('properties')
      .select(PROPERTY_FIELDS)
      .eq('is_active', true)
      .eq('is_hidden', false)
      .in('location_id', cityIds.length ? cityIds : [opts.cityId])
      .neq('property_type', 'long_term_rental')
      .gte('max_guests', opts.people)
      .gt('price_per_night', 0)
      .order('rating', { ascending: false, nullsFirst: false })
      .limit(40);
    const rows = ((data ?? []) as Record<string, any>[]).filter((p) => !p.minimum_nights || p.minimum_nights <= nights);
    const out = await Promise.all(
      rows.map((p) => toStay(p, opts.checkIn, opts.checkOut, nights)),
    );
    return out.filter((s): s is PlanStay => !!s && s.total > 0);
  })();

  const carsPromise = (async () => {
    if (!opts.withCar) return [] as PlanCar[];
    const list = await findPlanVehicles({
      locationId: opts.cityId,
      checkIn: opts.checkIn,
      checkOut: opts.checkOut,
      userId: opts.userId,
      quote: opts.quote,
      limit: 12,
    });
    const ids = list.map((v) => v.id);
    const photos = new Map<string, string[]>();
    if (ids.length) {
      const { data } = await supabase
        .from('vehicle_photos')
        .select('vehicle_id, url, display_order')
        .in('vehicle_id', ids)
        .order('display_order', { ascending: true });
      for (const p of (data ?? []) as { vehicle_id: string; url: string }[]) photos.set(p.vehicle_id, [...(photos.get(p.vehicle_id) ?? []), p.url]);
    }
    return list
      .map((v) => ({ ...v, photos: mergePhotos(photos.get(v.id), v.images, v.photo ? [v.photo] : []) }))
      .sort(
        (a, b) =>
          Number((b.seats ?? 0) >= opts.people) - Number((a.seats ?? 0) >= opts.people) ||
          a.quote.totalPrice - b.quote.totalPrice,
      );
  })();

  const [stays, cars] = await Promise.all([staysPromise, carsPromise]);
  if (!stays.length) return { plans: [], stays: [], cars, cityName };

  const baseCar = opts.withCar ? cars[0] ?? null : null;
  const fits = cars.filter((c) => (c.seats ?? 0) >= opts.people);
  const cCar = opts.withCar && cars.length ? (fits.length ? fits : cars)[(fits.length ? fits : cars).length - 1] : null;
  const score = (s: PlanStay) => (s.rating ?? 0) * 2 + Math.min(s.reviewCount, 20) / 10;
  const used = new Set<string>();
  const plans: ProposedPlan[] = [];
  const add = (key: ProposedPlan['key'], label: string, hint: string, stay: PlanStay | undefined, car: PlanCar | null) => {
    if (!stay || used.has(stay.id)) return;
    used.add(stay.id);
    plans.push({ key, label, hint, stay, car, total: stay.total + (car?.quote.totalPrice ?? 0) });
  };
  const byPrice = [...stays].sort((a, b) => a.total - b.total);
  const fitting = byPrice.filter((s) => s.total + (baseCar?.quote.totalPrice ?? 0) <= opts.budget);
  add('budget', 'Le plus doux', 'Le Plan le moins cher pour vos dates', byPrice[0], baseCar);
  add(
    'balance',
    'Le bon équilibre',
    fitting.length ? 'Le logement le mieux noté dans votre budget' : 'Le logement le mieux noté',
    [...(fitting.length ? fitting : byPrice)].filter((s) => !used.has(s.id)).sort((a, b) => score(b) - score(a))[0],
    baseCar,
  );
  const comfortPool = byPrice.filter((s) => !used.has(s.id) && s.total + (cCar?.quote.totalPrice ?? 0) <= opts.budget);
  const roomiest = byPrice
    .filter((s) => !used.has(s.id))
    .sort((a, b) => (b.bedrooms ?? 0) - (a.bedrooms ?? 0) || b.maxGuests - a.maxGuests || a.total - b.total)[0];
  add(
    'comfort',
    'Pour se faire plaisir',
    comfortPool.length ? 'Le plus confortable sans dépasser votre budget' : "Le plus d'espace",
    comfortPool[comfortPool.length - 1] ?? roomiest,
    cCar,
  );
  return { plans, stays: byPrice, cars, cityName };
}

/**
 * Fiche logement : d'autres logements de la même ville selon la recherche en cours
 * (assez de place pour les voyageurs ; libres aux dates, avec le prix réel du séjour).
 * Sans dates : prix « dès / nuit » (nights = 0, total = prix par nuit).
 */
export async function suggestStays(opts: {
  /** Logement à exclure (fiche logement) ; absent sur une fiche voiture. */
  propertyId?: string | null;
  locationId: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  guests?: number | null;
  limit?: number;
}): Promise<PlanStay[]> {
  if (!opts.locationId) return [];
  const limit = opts.limit ?? 8;
  const city = await resolveCity(opts.locationId);
  const ids = city.ids.length ? city.ids : [opts.locationId];
  let q = supabase
    .from('properties')
    .select(PROPERTY_FIELDS)
    .eq("is_active", true)
    .eq("is_hidden", false)
    .in("location_id", ids)
    .neq("property_type", "long_term_rental")
    .gt("price_per_night", 0)
    .order("rating", { ascending: false, nullsFirst: false })
    .limit(20);
  if (opts.guests && opts.guests > 0) q = q.gte("max_guests", opts.guests);
  if (opts.propertyId) q = q.neq("id", opts.propertyId);
  const { data } = await q;
  const rows = (data ?? []) as unknown as Record<string, any>[];
  const nights = opts.checkIn && opts.checkOut ? nightsBetween(opts.checkIn, opts.checkOut) : 0;
  if (nights >= 1) {
    const ok = rows.filter((p) => !p.minimum_nights || p.minimum_nights <= nights);
    const out = await Promise.all(ok.map((p) => toStay(p, opts.checkIn!, opts.checkOut!, nights).catch(() => null)));
    return out.filter((s): s is PlanStay => !!s && s.total > 0).slice(0, limit);
  }
  return rows.slice(0, limit).map((p) => ({
    id: p.id,
    title: p.title,
    photos: mergePhotos(
      [...((p.property_photos ?? []) as { url: string; display_order: number | null; is_main: boolean | null }[])]
        .sort((a, b) => Number(!!b.is_main) - Number(!!a.is_main) || (a.display_order ?? 0) - (b.display_order ?? 0))
        .map((x) => x.url),
      p.images,
    ),
    rating: p.rating ?? null,
    reviewCount: p.review_count ?? 0,
    maxGuests: p.max_guests,
    bedrooms: p.bedrooms ?? null,
    locationLabel: p.location_label ?? null,
    total: Number(p.price_per_night) || 0,
    nights: 0,
    raw: p,
  }));
}
