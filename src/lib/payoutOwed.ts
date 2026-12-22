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
