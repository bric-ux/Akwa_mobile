import { supabase } from '../services/supabase';
import {
  nightsBetween,
  resolveBookingAmounts,
  settleModifiedStay,
  toCalculationDetailsRow,
  type FrozenStay,
} from './bookingAmounts';
import { fetchBookingCalculationDetails, saveBookingCalculationDetails } from './bookingCalculationDetails';

export type FrozenBooking = FrozenStay & {
  bookingId: string;
  propertyId: string;
  status: string;
  pricePerNight: number;
};

/** Réservation telle qu'enregistrée, avant modification. */
export async function loadFrozenBooking(bookingId: string): Promise<FrozenBooking> {
  const [{ data: b, error }, details] = await Promise.all([
    supabase
      .from('bookings')
      .select(
        `id, property_id, status, check_in_date, check_out_date, total_price, host_net_amount, discount_amount, original_total, created_at,
         properties(price_per_night, cleaning_fee, taxes, free_cleaning_min_days, discount_enabled, discount_min_nights, discount_percentage,
           long_stay_discount_enabled, long_stay_discount_min_nights, long_stay_discount_percentage)`,
      )
      .eq('id', bookingId)
      .single(),
    fetchBookingCalculationDetails(bookingId),
  ]);
  if (error || !b) throw error ?? new Error('Réservation introuvable');
  const p = (Array.isArray(b.properties) ? b.properties[0] : b.properties) as any;
  return {
    bookingId,
    propertyId: b.property_id,
    status: b.status ?? 'pending',
    pricePerNight: p?.price_per_night ?? 0,
    checkIn: b.check_in_date,
    checkOut: b.check_out_date,
    amounts: resolveBookingAmounts({
      booking: b,
      details,
      nights: nightsBetween(b.check_in_date, b.check_out_date),
      cleaningFee: p?.cleaning_fee,
      taxesPerNight: p?.taxes,
      freeCleaningMinDays: p?.free_cleaning_min_days,
    }),
    listing: {
      cleaningFee: p?.cleaning_fee,
      freeCleaningMinDays: p?.free_cleaning_min_days,
      discounts: [
        { enabled: p?.discount_enabled, minNights: p?.discount_min_nights, percentage: p?.discount_percentage },
        {
          enabled: p?.long_stay_discount_enabled,
          minNights: p?.long_stay_discount_min_nights,
          percentage: p?.long_stay_discount_percentage,
        },
      ],
    },
  };
}

/** Applique des dates et un total acceptés : réservation puis détail figé. */
export async function applyBookingModification(
  frozen: FrozenBooking,
  next: { checkIn: string; checkOut: string; guestsCount: number; total: number },
): Promise<void> {
  const amounts = settleModifiedStay(frozen, next.checkIn, next.checkOut, next.total);
  const { error } = await supabase
    .from('bookings')
    .update({
      check_in_date: next.checkIn,
      check_out_date: next.checkOut,
      guests_count: next.guestsCount,
      total_price: next.total,
      host_net_amount: amounts.hostNetAmount,
      discount_amount: amounts.discountAmount,
      discount_applied: amounts.discountAmount > 0,
      original_total: amounts.basePrice,
      updated_at: new Date().toISOString(),
    })
    .eq('id', frozen.bookingId);
  if (error) throw error;
  await saveBookingCalculationDetails(
    toCalculationDetailsRow(frozen.bookingId, amounts, {
      nights: nightsBetween(next.checkIn, next.checkOut),
      status: frozen.status,
      cleaningFee: amounts.cleaningFee,
      taxesPerNight: amounts.taxes / nightsBetween(next.checkIn, next.checkOut),
      freeCleaningMinDays: frozen.listing.freeCleaningMinDays,
    }),
  );
}
