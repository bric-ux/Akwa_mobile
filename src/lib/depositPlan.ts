/**
 * « Espèces » : 20 % payés en ligne (Wave ou carte) à la réservation, le reste en espèces à l'arrivée.
 * Même part que supabase/functions/_shared/paymentGuards.ts (onlineShare).
 */
export const DEPOSIT_PLAN = 'deposit20';
export const DEPOSIT_PERCENT = 20;

export type OnlineMethod = 'wave' | 'card';
export type BookingPaymentPlan = 'full' | typeof DEPOSIT_PLAN;

export const depositAmount = (total: number) => Math.round(total * (DEPOSIT_PERCENT / 100));
export const cashOnArrival = (total: number) => Math.round(total) - depositAmount(total);

/** Somme à payer en ligne maintenant. */
export const onlineAmount = (total: number, plan: string | null | undefined) =>
  plan === DEPOSIT_PLAN ? depositAmount(total) : Math.round(total);

/** Somme remboursée à l'annulation : avant l'arrivée, seul l'acompte avait été payé. */
export function cancelledRefund(b: {
  total: number;
  penalty?: number | null;
  cashDue?: number | null;
  cancelledAt?: string | null;
  startDate?: string | null;
}): number {
  const beforeArrival = !b.cancelledAt || !b.startDate || b.cancelledAt.slice(0, 10) < b.startDate.slice(0, 10);
  const paid = beforeArrival ? b.total - (b.cashDue ?? 0) : b.total;
  return Math.max(0, paid - (b.penalty ?? 0));
}

/**
 * Acompte au moment d'une annulation. Avant l'arrivée, seul l'acompte a été payé : la part non
 * remboursable est retenue dessus. Ensuite, le reste a été remis à l'hôte : il rembourse directement.
 */
export function depositState(cashDue: number | null | undefined, startsAt: string | null | undefined, status?: string | null) {
  const due = Math.max(0, Number(cashDue) || 0);
  const start = startsAt ? new Date(startsAt.length > 10 ? startsAt : `${startsAt}T00:00:00`) : null;
  const started = !!start && status !== 'pending' && Date.now() >= start.getTime();
  return {
    /** Reste pas encore remis : à retirer de la somme remboursée. */
    unpaidCash: due > 0 && !started ? due : 0,
    /** L'hôte a tout le reste en espèces : remboursement de la main à la main. */
    refundByHost: due > 0 && started,
  };
}
