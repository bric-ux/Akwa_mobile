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
    .select("id, code, name, organizer_id, location_id, place_name, check_in, check_out, guests, budget, status")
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

/** Nouveaux messages en direct (et rafraîchissement des membres quand quelqu'un rejoint). */
export function subscribeTrip(tripId: string, onMessage: (m: TripMessage) => void) {
  const channel = supabase
    .channel(`trip:${tripId}`)
    .on(
      "postgres_changes" as never,
      { event: "INSERT", schema: "public", table: "trip_messages", filter: `trip_id=eq.${tripId}` },
      (payload: { new: TripMessage }) => onMessage(payload.new),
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
