import { supabase } from '../services/supabase';
import type { StoredCalculationDetails, toCalculationDetailsRow } from './bookingAmounts';

/** Détail de calcul figé d'une réservation de logement (null si absent ou non lisible). */
export async function fetchBookingCalculationDetails(bookingId: string): Promise<StoredCalculationDetails | null> {
  const { data, error } = await supabase
    .from('booking_calculation_details')
    .select('base_price, price_after_discount, discount_amount, service_fee, host_commission, effective_cleaning_fee, effective_taxes, total_price, host_net_amount')
    .eq('booking_id', bookingId)
    .eq('booking_type', 'property')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.warn('Détail de calcul illisible:', error.message);
    return null;
  }
  return data as StoredCalculationDetails | null;
}

/** Enregistre ou remplace le détail figé. N'interrompt jamais la réservation en cas d'échec. */
export async function saveBookingCalculationDetails(row: ReturnType<typeof toCalculationDetailsRow>): Promise<void> {
  try {
    const { data: updated, error: updateError } = await supabase
      .from('booking_calculation_details')
      .update({ ...row, updated_at: new Date().toISOString() })
      .eq('booking_id', row.booking_id)
      .eq('booking_type', 'property')
      .select('id');
    if (updateError) throw updateError;
    if (updated && updated.length > 0) return;
    const { error } = await supabase.from('booking_calculation_details').insert(row);
    if (error) throw error;
  } catch (e) {
    console.error('Enregistrement du détail de calcul impossible:', e);
  }
}

/** Détails figés de plusieurs réservations de logement, par identifiant de réservation. */
export async function fetchBookingCalculationDetailsMap(bookingIds: string[]): Promise<Map<string, StoredCalculationDetails>> {
  const out = new Map<string, StoredCalculationDetails>();
  for (let i = 0; i < bookingIds.length; i += 100) {
    const { data, error } = await supabase
      .from('booking_calculation_details')
      .select('booking_id, base_price, price_after_discount, discount_amount, service_fee, host_commission, effective_cleaning_fee, effective_taxes, total_price, host_net_amount')
      .in('booking_id', bookingIds.slice(i, i + 100))
      .eq('booking_type', 'property')
      .order('created_at', { ascending: true });
    if (error) {
      console.warn('Détails de calcul illisibles:', error.message);
      continue;
    }
    for (const row of data ?? []) out.set(row.booking_id, row as StoredCalculationDetails);
  }
  return out;
}
