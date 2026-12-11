/**
 * Payer à plusieurs (cagnotte Wave ou carte) — appels à l'edge function group-payment (même serveur que le site).
 */
import { supabase } from './supabase';
import { getWebAppOrigin } from '../utils/shareListingLink';

/** member_id : part d'un membre de voyage de groupe (liée à son compte). */
export type GroupShareInput = { label: string; amount: number; member_id?: string };

export type GroupShare = {
  id: string;
  label: string | null;
  amount: number;
  is_organizer: boolean;
  status: 'pending' | 'paid';
  paid_by: string | null;
  /** Part d'un membre de voyage : seul ce membre (connecté) peut la payer. */
  member?: boolean;
  /** Part du membre connecté. */
  mine?: boolean;
};

export type GroupPayment = {
  code: string;
  status: string;
  status_reason: string | null;
  deadline: string;
  /** Tant que l'organisateur n'a pas payé sa part : fin du blocage de 10 min des dates. */
  hold_until?: string | null;
  /** Date limite pour réunir l'argent une fois la cagnotte ouverte. */
  collect_until?: string | null;
  check_in_date: string;
  check_out_date: string;
  guests_count: number;
  total_price: number;
  paid_total: number;
  is_organizer: boolean;
  booking_id: string | null;
  organizer_first_name: string;
  booking_type?: 'property' | 'vehicle' | 'plan';
  property_total?: number | null;
  vehicle?: {
    id: string;
    title: string;
    photo: string | null;
    start_datetime: string | null;
    end_datetime: string | null;
    with_driver: boolean;
    total: number;
  } | null;
  start_datetime?: string | null;
  end_datetime?: string | null;
  property: { id: string; title: string; city: string; photo: string | null };
  shares: GroupShare[];
  just_paid: string | null;
};

export const GROUP_MIN_SHARE = 5000;
export const GROUP_MAX_SHARES = 10;

export const groupPaymentLink = (code: string) => `${getWebAppOrigin()}/payer/${code}`;

async function callGroup<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('group-payment', { body });
  if (error) {
    let message: string | null = null;
    try {
      const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
      if (ctx?.json) message = (await ctx.json())?.error ?? null;
    } catch {
      message = null;
    }
    throw new Error(message || 'Une erreur est survenue. Réessayez.');
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as T;
}

export type GroupPayMethod = 'wave' | 'card';
type PayResult = { url?: string; wave_launch_url?: string; method?: GroupPayMethod };

/** URL de paiement (Wave ou Stripe) renvoyée par le serveur. */
export const paymentUrl = (r: PayResult) => r.url ?? r.wave_launch_url ?? '';

export function createGroupPayment(
  booking: Record<string, unknown>,
  shares: GroupShareInput[],
  opts: {
    method?: GroupPayMethod;
    bookingType?: 'property' | 'vehicle' | 'plan';
    vehicle?: Record<string, unknown>;
    /** Plan partagé (code à 4 chiffres) : la cagnotte y est rattachée. */
    planShareCode?: string | null;
    /** Voyage de groupe : la cagnotte y est rattachée (organisateur seulement). */
    tripId?: string | null;
  } = {},
) {
  return callGroup<PayResult & { wave_launch_url: string; code: string; link: string; deadline: string }>({
    action: 'create',
    booking_type: opts.bookingType ?? 'property',
    method: opts.method ?? 'wave',
    booking,
    vehicle: opts.vehicle,
    shares,
    plan_share_code: opts.planShareCode ?? undefined,
    trip_id: opts.tripId ?? undefined,
  });
}

export function getGroupPayment(code: string) {
  return callGroup<GroupPayment>({ action: 'get', code });
}

export function payGroupShare(code: string, shareId: string, payerName: string, payerPhone: string, method: GroupPayMethod = 'wave') {
  return callGroup<PayResult>({
    action: 'pay',
    code,
    method,
    share_id: shareId,
    payer_name: payerName,
    payer_phone: payerPhone,
  });
}

export function payGroupRemaining(code: string, method: GroupPayMethod = 'wave') {
  return callGroup<PayResult>({ action: 'pay', code, remaining: true, method });
}

export function cancelGroupPayment(code: string) {
  return callGroup<{ success: boolean }>({ action: 'cancel', code });
}

/** Cagnottes en cours de l'utilisateur (lecture directe, RLS : organisateur). */
export async function listMyOpenGroupPayments(userId: string) {
  const { data } = await supabase
    .from('group_payments')
    .select('code, status, deadline, total_price, check_in_date, check_out_date, properties(title), vehicles(title, brand, model)')
    .eq('organizer_id', userId)
    .in('status', ['collecting', 'complete', 'booking'])
    .order('created_at', { ascending: false });
  return (data || []) as Array<{
    code: string;
    status: string;
    deadline: string;
    total_price: number;
    check_in_date: string;
    check_out_date: string;
    properties: { title?: string } | null;
    vehicles: { title?: string; brand?: string; model?: string } | null;
  }>;
}

/** Parts égales ; l'arrondi va sur la part de l'organisateur (la première). */
export function equalShares(total: number, count: number, previous: GroupShareInput[] = []): GroupShareInput[] {
  const n = Math.max(2, Math.min(GROUP_MAX_SHARES, count));
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => ({
    ...(previous[i]?.member_id ? { member_id: previous[i].member_id } : {}),
    label: previous[i]?.label ?? (i === 0 ? 'Moi' : ''),
    amount: i === 0 ? total - base * (n - 1) : base,
  }));
}

export function groupSharesError(total: number, shares: GroupShareInput[]): string | null {
  if (shares.length < 2) return 'Il faut au moins 2 participants.';
  if (shares.some((s) => !(s.amount >= GROUP_MIN_SHARE))) {
    return `Chaque part doit être d'au moins ${GROUP_MIN_SHARE.toLocaleString('fr-FR')} FCFA.`;
  }
  const diff = Math.round(total - shares.reduce((a, s) => a + (Number(s.amount) || 0), 0));
  if (diff !== 0) {
    return diff > 0
      ? `Il reste ${diff.toLocaleString('fr-FR')} FCFA à répartir.`
      : `Les parts dépassent le total de ${(-diff).toLocaleString('fr-FR')} FCFA.`;
  }
  return null;
}
