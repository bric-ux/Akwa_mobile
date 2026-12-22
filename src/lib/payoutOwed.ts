import { supabase } from '../services/supabase';

/**
 * Un versement n'est dû à l'hôte que si AkwaHome a réellement reçu l'argent en ligne (Wave / carte)
 * et que la réservation n'est pas annulée. En espèces, l'hôte encaisse lui-même : rien à lui verser.
 * Une annulation payée en ligne se règle dans Remboursements (voyageur), pas en versement.
 */
const PAID = ['completed', 'succeeded', 'paid'];

/** Réservations (ids) pour lesquelles un paiement en ligne a bien été reçu. */
export async function bookingsPaidOnline(kind: 'property' | 'vehicle', bookingIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(bookingIds.filter(Boolean)));
  const out = new Set<string>();
  if (!ids.length) return out;
  const table = kind === 'vehicle' ? 'vehicle_payments' : 'payments';
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await supabase
      .from(table)
      .select('booking_id, status, payment_method')
      .in('booking_id', ids.slice(i, i + 150))
      .in('status', PAID);
    for (const p of (data as any[]) || []) {
      if (p.booking_id && String(p.payment_method || '').toLowerCase() !== 'cash') out.add(p.booking_id);
    }
  }
  return out;
}

/** Un versement déjà fait reste visible (historique) ; sinon il faut un paiement en ligne et une réservation active. */
export function isPayoutOwed(
  adminPaymentStatus: string | null | undefined,
  bookingStatus: string | null | undefined,
  paidOnline: boolean,
): boolean {
  if (adminPaymentStatus === 'paid') return true;
  return paidOnline && bookingStatus !== 'cancelled';
}

/** Comptes de l'équipe (admins, semi-admins, comptes exclus des stats) : leurs réservations sont des tests. */
export async function fetchTeamIds(): Promise<Set<string>> {
  const db = supabase as any;
  const [roles, admins, excluded] = await Promise.all([
    db.from('user_roles').select('user_id').in('role', ['admin', 'semi_admin']),
    db.from('profiles').select('user_id').eq('role', 'admin'),
    db.from('stats_excluded_users').select('user_id'),
  ]);
  return new Set<string>(
    [...(roles?.data || []), ...(admins?.data || []), ...(excluded?.data || [])].map((r: any) => r.user_id).filter(Boolean),
  );
}

/** Versement lié à l'équipe (hôte / propriétaire / bénéficiaire ou client de l'équipe). */
export function isTeamPayout(p: any, team: Set<string>): boolean {
  const ids = [
    p?.host_id,
    p?.owner_id,
    p?.beneficiary_user_id,
    p?.booking?.guest_id,
    p?.booking?.renter_id,
    p?.booking?.properties?.host_id,
    p?.booking?.vehicles?.owner_id,
  ];
  return ids.some((id) => id && team.has(id));
}
