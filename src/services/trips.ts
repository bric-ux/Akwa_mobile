import { supabase } from './supabase';
import { getWebAppOrigin } from '../utils/shareListingLink';

/** Voyages de groupe : un espace partagé (membres + discussion), rejoint par lien ou code à 4 chiffres. */

// Les tables des voyages ne sont pas encore dans les types générés.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type TripSummary = {
  id: string;
  code: string | null;
  name: string;
  place_name: string | null;
  check_in: string | null;
  check_out: string | null;
  guests: number | null;
  status: string;
  member_count: number;
  last_message: string | null;
  last_message_at: string;
  unread: number;
};

export type Trip = {
  id: string;
  code: string | null;
  name: string;
  organizer_id: string;
  location_id: string | null;
  place_name: string | null;
  check_in: string | null;
  check_out: string | null;
  guests: number | null;
  budget: number | null;
  status: string;
  chosen_property_id: string | null;
  chosen_vehicle_id: string | null;
  group_payment_id: string | null;
};

export type TripInvite = {
  id: string;
  name: string;
  organizer_name: string;
  place_name: string | null;
  check_in: string | null;
  check_out: string | null;
  guests: number | null;
  member_count: number;
  is_member: boolean;
  status: string;
};

export type TripMember = { user_id: string; first_name: string; avatar_url: string | null; role: string; joined_at: string };

export type TripMessage = {
  id: string;
  trip_id: string;
  sender_id: string | null;
  kind: "text" | "system";
  body: string;
  created_at: string;
};

export async function createTrip(input: {
  name: string;
  locationId: string | null;
  placeName: string | null;
  checkIn: string | null;
  checkOut: string | null;
  guests: number | null;
  budget: number | null;
}): Promise<{ id: string; code: string }> {
  const { data, error } = await db.rpc("create_trip", {
    p_name: input.name,
    p_location_id: input.locationId,
    p_place_name: input.placeName,
    p_check_in: input.checkIn,
    p_check_out: input.checkOut,
    p_guests: input.guests,
    p_budget: input.budget,
  });
  const row = (data ?? [])[0];
  if (error || !row) throw error ?? new Error("create_trip");
  return row;
}

export async function getTripInvite(code: string): Promise<TripInvite | null> {
  const { data } = await db.rpc("get_trip_invite", { p_code: code });
  return ((data ?? []) as TripInvite[])[0] ?? null;
}

export async function joinTrip(code: string): Promise<string> {
  const { data, error } = await db.rpc("join_trip", { p_code: code });
  if (error || !data) throw error ?? new Error("join_trip");
  return String(data);
}

export async function listMyTrips(): Promise<TripSummary[]> {
  const { data } = await db.rpc("list_my_trips");
  return (data ?? []) as TripSummary[];
}

export async function getTrip(id: string): Promise<Trip | null> {
  const { data } = await db
    .from("trips")
    .select(
      "id, code, name, organizer_id, location_id, place_name, check_in, check_out, guests, budget, status, chosen_property_id, chosen_vehicle_id, group_payment_id",
    )
    .eq("id", id)
    .maybeSingle();
  return (data as Trip) ?? null;
}

export async function getTripMembers(tripId: string): Promise<TripMember[]> {
  const { data } = await db.rpc("get_trip_members", { p_trip: tripId });
  return (data ?? []) as TripMember[];
}

export async function listTripMessages(tripId: string): Promise<TripMessage[]> {
  const { data } = await db
    .from("trip_messages")
    .select("id, trip_id, sender_id, kind, body, created_at")
    .eq("trip_id", tripId)
    .order("created_at", { ascending: true })
    .limit(500);
  return (data ?? []) as TripMessage[];
}

export async function sendTripMessage(tripId: string, senderId: string, body: string): Promise<TripMessage> {
  const { data, error } = await db
    .from("trip_messages")
    .insert({ trip_id: tripId, sender_id: senderId, body: body.trim() })
    .select("id, trip_id, sender_id, kind, body, created_at")
    .single();
  if (error || !data) throw error ?? new Error("send");
  return data as TripMessage;
}

export async function markTripRead(tripId: string, userId: string) {
  await db.from("trip_members").update({ last_read_at: new Date().toISOString() }).eq("trip_id", tripId).eq("user_id", userId);
}

/** Nouveaux messages en direct ; onItems quand la sélection change (ajout / retrait). */
export function subscribeTrip(tripId: string, onMessage: (m: TripMessage) => void, onItems?: () => void) {
  const channel = supabase
    .channel(`trip:${tripId}`)
    .on(
      "postgres_changes" as never,
      { event: "INSERT", schema: "public", table: "trip_messages", filter: `trip_id=eq.${tripId}` },
      (payload: { new: TripMessage }) => onMessage(payload.new),
    )
    .on(
      "postgres_changes" as never,
      { event: "*", schema: "public", table: "trip_items", filter: `trip_id=eq.${tripId}` },
      () => onItems?.(),
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

export const tripInviteLink = (code: string) => `${getWebAppOrigin()}/plan/${code}`;

export function tripInviteMessage(t: { name: string; code: string; place_name?: string | null }) {
  return `Rejoins notre voyage « ${t.name} »${t.place_name ? ` à ${t.place_name}` : ""} sur AkwaHome : on choisit ensemble le logement et la voiture, et chacun paie sa part.\nCode : ${t.code}\n👉 ${tripInviteLink(t.code)}`;
}

const fmt = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
export function tripDates(t: { check_in: string | null; check_out: string | null }) {
  if (!t.check_in || !t.check_out) return "Dates à choisir";
  return `${fmt(t.check_in)} → ${fmt(t.check_out)}`;
}

// ———————————————————————————————————————— sélection (étape 2)

export type TripItem = {
  id: string;
  kind: "property" | "vehicle";
  property_id: string | null;
  vehicle_id: string | null;
  added_by: string | null;
  added_by_name: string;
  created_at: string;
  votes: number;
  my_vote: boolean;
  voters: string | null;
  title: string;
  photo: string | null;
  subtitle: string | null;
  capacity: number | null;
  unit_price: number | null;
  with_driver: boolean;
};

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const listTripItems = (tripId: string) => rpc<TripItem[]>("list_trip_items", { p_trip: tripId }).then((d) => d ?? []);
export const addTripItem = (tripId: string, propertyId: string | null, vehicleId: string | null) =>
  rpc<number>("add_trip_item", { p_trip: tripId, p_property: propertyId, p_vehicle: vehicleId });
export const addTripFavorites = (tripId: string) => rpc<number>("add_trip_favorites", { p_trip: tripId });
export const removeTripItem = (itemId: string) => rpc<void>("remove_trip_item", { p_item: itemId });
export const voteTripItem = (itemId: string, on: boolean) => rpc<void>("vote_trip_item", { p_item: itemId, p_on: on });

// ———————————————————————————————————————— choix + cagnotte (étape 3)

export const chooseTrip = (tripId: string, propertyId: string | null, vehicleId: string | null) =>
  rpc<void>("choose_trip", { p_trip: tripId, p_property: propertyId, p_vehicle: vehicleId });
export const nudgeTrip = (tripId: string) => rpc<void>("trip_nudge", { p_trip: tripId });
export const setTripMuted = (tripId: string, muted: boolean) => rpc<void>("set_trip_muted", { p_trip: tripId, p_muted: muted });
export const leaveTrip = (tripId: string) => rpc<void>("leave_trip", { p_trip: tripId });

export type TripPotShare = {
  id: string;
  label: string;
  name: string;
  amount: number;
  status: "pending" | "paid";
  is_organizer: boolean;
  mine: boolean;
  member: boolean;
  paid_by: string;
  paid_at: string | null;
};
export type TripPot = {
  code: string;
  status: string;
  status_reason: string | null;
  deadline: string;
  total: number;
  paid: number;
  booking_type: string;
  shares: TripPotShare[];
};
export const getTripPot = (tripId: string) => rpc<TripPot | null>("get_trip_pot", { p_trip: tripId });

/** Lien de paiement de ma part (ou du reste, pour l'organisateur). */
export async function payTripShare(opts: { code: string; shareId?: string; remaining?: boolean; method: "wave" | "card" }) {
  const { data, error } = await supabase.functions.invoke("group-payment", {
    body: { action: "pay", code: opts.code, share_id: opts.shareId, remaining: opts.remaining === true, method: opts.method },
  });
  if (error) {
    let msg = "Paiement indisponible, réessayez.";
    try {
      const ctx = (error as { context?: Response }).context;
      msg = (ctx ? (await ctx.json())?.error : null) || msg;
    } catch {
      /* message par défaut */
    }
    throw new Error(msg);
  }
  const url = (data as { url?: string })?.url;
  if (!url) throw new Error((data as { error?: string })?.error || "Paiement indisponible, réessayez.");
  return url;
}

export async function cancelTripPot(code: string) {
  const { error } = await supabase.functions.invoke("group-payment", { body: { action: "cancel", code } });
  if (error) throw error;
}

// ———————————————————————————————————————— séjour réservé (étape 4)

export type TripStay = {
  group_status: string;
  check_in: string;
  check_out: string;
  guests: number;
  total: number;
  property: {
    id: string;
    title: string;
    location_label: string | null;
    check_in_time: string | null;
    photo: string | null;
    booking_status: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    host_name: string;
  } | null;
  vehicle: {
    id: string;
    title: string;
    photo: string | null;
    booking_status: string | null;
    start_datetime: string | null;
    end_datetime: string | null;
    pickup_location: string | null;
  } | null;
  organizer_booking_id: string | null;
  organizer_vehicle_booking_id: string | null;
};
export const getTripStay = (tripId: string) => rpc<TripStay | null>("get_trip_stay", { p_trip: tripId });

/** « J-12 », « Demain », « Aujourd'hui », ou null une fois passé. */
export function countdown(checkIn: string) {
  const d = Math.round((Date.parse(`${checkIn}T00:00:00Z`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) / 86400000);
  if (d < 0) return null;
  if (d === 0) return "C'est aujourd'hui !";
  if (d === 1) return "C'est demain !";
  return `J-${d}`;
}

export const tripFcfa = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} FCFA`;

/** Mon réglage de sourdine pour ce voyage. */
export async function getTripMuted(tripId: string, userId: string) {
  const { data } = await db.from("trip_members").select("muted").eq("trip_id", tripId).eq("user_id", userId).maybeSingle();
  return !!(data as { muted?: boolean } | null)?.muted;
}

/** Modifier les critères du voyage (organisateur). */
export async function updateTrip(
  tripId: string,
  patch: { name?: string; check_in?: string | null; check_out?: string | null; guests?: number | null; budget?: number | null },
) {
  const { error } = await db.from("trips").update(patch).eq("id", tripId);
  if (error) throw error;
}
