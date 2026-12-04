/**
 * Codes promo des campagnes (influenceurs) — même logique que le site (website/src/lib/promoCodes.ts).
 * La règle et la remise sont calculées par le serveur (fonctions SQL promo_quote / promo_reserve) :
 * une campagne activée ou désactivée dans l'admin s'applique sans nouvelle version de l'app.
 *
 * La remise est payée par AkwaHome : elle baisse le total payé par le voyageur, mais n'entre
 * jamais dans discountAmount / hostNetAmount (le versement de l'hôte ne change pas).
 */
import { supabase } from './supabase';

export type PromoQuote = {
  ok: boolean;
  error?: string;
  code?: string;
  discountAmount?: number;
  minAmount?: number;
  minNights?: number;
};

type RawQuote = {
  ok?: boolean;
  error?: string;
  code?: string;
  discount_amount?: number | string;
  min_amount?: number | string;
  min_nights?: number | string;
};

function parse(raw: RawQuote | null): PromoQuote {
  if (!raw || !raw.ok) {
    return {
      ok: false,
      error: raw?.error || 'invalid',
      minAmount: raw?.min_amount != null ? Number(raw.min_amount) : undefined,
      minNights: raw?.min_nights != null ? Number(raw.min_nights) : undefined,
    };
  }
  return { ok: true, code: String(raw.code), discountAmount: Math.round(Number(raw.discount_amount) || 0) };
}

const normalize = (code: string) => code.trim().toUpperCase();

/** Vérifie un code et calcule la remise sur `amount` (total à payer avant remise, en FCFA). */
export async function quotePromo(code: string, amount: number, nights: number): Promise<PromoQuote> {
  try {
    const { data, error } = await (supabase.rpc as any)('promo_quote', {
      p_code: normalize(code),
      p_booking_type: 'property',
      p_amount: Math.round(amount),
      p_nights: nights,
    });
    if (error) return { ok: false, error: 'unavailable' };
    return parse(data as RawQuote);
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

/** Réserve le code juste avant le paiement / la réservation. La remise renvoyée fait foi. */
export async function reservePromo(params: {
  code: string;
  amount: number;
  nights: number;
  propertyId: string;
  checkIn: string;
  checkOut: string;
  checkoutToken?: string | null;
}): Promise<PromoQuote> {
  try {
    const { data, error } = await (supabase.rpc as any)('promo_reserve', {
      p_code: normalize(params.code),
      p_booking_type: 'property',
      p_amount: Math.round(params.amount),
      p_nights: params.nights,
      p_property_id: params.propertyId,
      p_check_in: params.checkIn,
      p_check_out: params.checkOut,
      p_checkout_token: params.checkoutToken ?? null,
    });
    if (error) return { ok: false, error: 'unavailable' };
    return parse(data as RawQuote);
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export function promoErrorMessage(q: PromoQuote, lang: string = 'fr'): string {
  const en = lang === 'en';
  const n = (v?: number) => (v ? Math.round(v).toLocaleString(en ? 'en-US' : 'fr-FR') : '');
  const fr: Record<string, string> = {
    invalid: 'Code promo invalide',
    inactive: "Ce code promo n'est plus actif",
    not_started: "Ce code promo n'est pas encore actif",
    expired: 'Ce code promo a expiré',
    not_applicable: 'Ce code promo ne s’applique pas à cette réservation',
    login_required: 'Connectez-vous pour utiliser un code promo',
    min_amount: `Ce code s'applique à partir de ${n(q.minAmount)} FCFA`,
    min_nights: `Ce code s'applique à partir de ${q.minNights ?? ''} nuits`,
    first_booking_only: 'Ce code est réservé à une première réservation',
    already_used: 'Vous avez déjà utilisé ce code promo',
    exhausted: "Ce code promo a atteint son nombre d'utilisations",
    budget_reached: 'Cette offre est terminée',
    unavailable: 'Impossible de vérifier le code pour le moment',
    dates_required: "Choisissez d'abord vos dates",
  };
  const enMsg: Record<string, string> = {
    invalid: 'Invalid promo code',
    inactive: 'This promo code is no longer active',
    not_started: 'This promo code is not active yet',
    expired: 'This promo code has expired',
    not_applicable: 'This promo code does not apply to this booking',
    login_required: 'Sign in to use a promo code',
    min_amount: `This code applies from ${n(q.minAmount)} FCFA`,
    min_nights: `This code applies from ${q.minNights ?? ''} nights`,
    first_booking_only: 'This code is for a first booking only',
    already_used: 'You have already used this promo code',
    exhausted: 'This promo code has reached its usage limit',
    budget_reached: 'This offer has ended',
    unavailable: 'Unable to check the code right now',
    dates_required: 'Choose your dates first',
  };
  const dict = en ? enMsg : fr;
  return dict[q.error || 'invalid'] || dict.invalid;
}
