import { useEffect, useState } from 'react';
import { supabase } from '../services/supabase';

const TABLES = { property: 'bookings', vehicle: 'vehicle_bookings', hotel: 'hotel_bookings' } as const;

/**
 * Acompte de 20 % : reste à payer en espèces à l'arrivée (cash_due_amount), lu en base.
 * `undefined` tant que la valeur n'est pas connue, 0 sans acompte.
 */
export function useCashDue(
  type: keyof typeof TABLES,
  bookingId: string | null | undefined,
  enabled = true,
): number | undefined {
  const [state, setState] = useState<{ id: string; due: number } | null>(null);

  useEffect(() => {
    if (!enabled || !bookingId) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase as any)
        .from(TABLES[type])
        .select('cash_due_amount')
        .eq('id', bookingId)
        .maybeSingle();
      if (cancelled || error) return;
      setState({ id: bookingId, due: Math.max(0, Number(data?.cash_due_amount) || 0) });
    })();
    return () => {
      cancelled = true;
    };
  }, [type, bookingId, enabled]);

  return state && state.id === bookingId ? state.due : undefined;
}
