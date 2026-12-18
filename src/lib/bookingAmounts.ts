/**
 * Montants d'une réservation de logement, figés à la réservation.
 * Règle : ne jamais repartir du prix ACTUEL de l'annonce pour afficher une réservation passée.
 * Module pur, identique à website/src/lib/bookingAmounts.ts (testé là-bas).
 */

export interface StoredCalculationDetails {
  base_price: number;
  price_after_discount: number;
  discount_amount?: number | null;
  service_fee?: number | null;
  host_commission?: number | null;
  effective_cleaning_fee?: number | null;
  effective_taxes?: number | null;
  total_price: number;
  host_net_amount: number;
}

export interface BookingAmounts {
  basePrice: number;
  discountAmount: number;
  priceAfterDiscount: number;
  cleaningFee: number;
  taxes: number;
  serviceFee: number;
  hostCommission: number;
  hostNetAmount: number;
  totalPaid: number;
}

/** Passage à la commission hôte de 10 % (avant : 2 %). */
const NEW_RATES_FROM = Date.parse('2026-11-11T00:00:00Z');
const HOST_FEE_PERCENT = 10;
const LEGACY_HOST_FEE_PERCENT = 2;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.max(1, Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000) || 1);
}

/** Montants à afficher : détail enregistré, sinon montants enregistrés sur la réservation. */
export function resolveBookingAmounts(input: {
  booking: {
    total_price: number;
    host_net_amount?: number | null;
    discount_amount?: number | null;
    original_total?: number | null;
    created_at?: string | null;
  };
  details?: StoredCalculationDetails | null;
  nights: number;
  /** Frais actuels de l'annonce : servent seulement à nommer un écart déjà payé. */
  cleaningFee?: number | null;
  taxesPerNight?: number | null;
  freeCleaningMinDays?: number | null;
}): BookingAmounts {
  const { booking, details, nights } = input;
  const total = num(booking.total_price);

  // Un détail dont le total diffère de la réservation est périmé (dates modifiées depuis).
  if (details && Math.abs(num(details.total_price) - total) <= 1) {
    return {
      basePrice: num(details.base_price),
      discountAmount: num(details.discount_amount),
      priceAfterDiscount: num(details.price_after_discount),
      cleaningFee: num(details.effective_cleaning_fee),
      taxes: num(details.effective_taxes),
      serviceFee: num(details.service_fee),
      hostCommission: num(details.host_commission),
      hostNetAmount: num(details.host_net_amount),
      totalPaid: total,
    };
  }

  const discountAmount = Math.max(0, num(booking.discount_amount));
  const freeCleaning = input.freeCleaningMinDays != null && input.freeCleaningMinDays > 0 && nights >= input.freeCleaningMinDays;
  const listingCleaning = freeCleaning ? 0 : Math.max(0, num(input.cleaningFee));
  const listingTaxes = Math.max(0, num(input.taxesPerNight)) * nights;

  const fromOriginal = num(booking.original_total) - discountAmount;
  const extra = total - fromOriginal;
  // Écart négatif : code promo. Écart trop grand : original_total périmé ou incohérent.
  const maxExtra = fromOriginal * 0.2 + listingCleaning + listingTaxes;
  const originalUsable = fromOriginal > 0 && extra <= maxExtra && extra >= -fromOriginal * 0.2;

  let priceAfterDiscount: number;
  let cleaningFee = 0;
  let taxes = 0;
  let serviceFee = 0;
  if (originalUsable) {
    priceAfterDiscount = fromOriginal;
    const paidExtra = Math.max(0, extra);
    cleaningFee = Math.min(listingCleaning, paidExtra);
    taxes = Math.min(listingTaxes, paidExtra - cleaningFee);
    serviceFee = paidExtra - cleaningFee - taxes;
  } else {
    const fees = listingCleaning + listingTaxes;
    if (fees < total) {
      cleaningFee = listingCleaning;
      taxes = listingTaxes;
    }
    priceAfterDiscount = total - cleaningFee - taxes;
  }

  const hostGross = priceAfterDiscount + cleaningFee + taxes;
  let hostNetAmount: number;
  if (booking.host_net_amount != null) {
    hostNetAmount = num(booking.host_net_amount);
  } else {
    const created = booking.created_at ? Date.parse(booking.created_at) : NaN;
    const pct = created < NEW_RATES_FROM ? LEGACY_HOST_FEE_PERCENT : HOST_FEE_PERCENT;
    hostNetAmount = hostGross - Math.round((priceAfterDiscount * pct) / 100);
  }

  return {
    basePrice: priceAfterDiscount + discountAmount,
    discountAmount,
    priceAfterDiscount,
    cleaningFee,
    taxes,
    serviceFee,
    hostCommission: Math.max(0, hostGross - hostNetAmount),
    hostNetAmount,
    totalPaid: total,
  };
}

export interface StayDiscount {
  enabled?: boolean | null;
  minNights?: number | null;
  percentage?: number | null;
}

/** Réservation avant modification : montants figés et règles de l'annonce. */
export interface FrozenStay {
  amounts: BookingAmounts;
  checkIn: string;
  checkOut: string;
  listing: {
    cleaningFee?: number | null;
    freeCleaningMinDays?: number | null;
    discounts: StayDiscount[];
  };
}

function nightsList(checkIn: string, checkOut: string): string[] {
  const out: string[] = [];
  for (let d = Date.parse(checkIn); d < Date.parse(checkOut) && out.length < 400; d += 86_400_000) {
    out.push(new Date(d).toISOString().slice(0, 10));
  }
  return out;
}

function modifiedFees(stay: FrozenStay, oldNights: number, newNights: number) {
  const min = num(stay.listing.freeCleaningMinDays);
  const isFree = (n: number) => min > 0 && n >= min;
  const { amounts } = stay;
  let cleaningFee = amounts.cleaningFee;
  if (isFree(newNights)) cleaningFee = 0;
  else if (cleaningFee === 0 && isFree(oldNights)) cleaningFee = num(stay.listing.cleaningFee);
  return {
    cleaningFee,
    taxes: Math.round((amounts.taxes / oldNights) * newNights),
    // Anciens frais voyageur (positif) ou code promo pris en charge par AkwaHome (négatif).
    extras: amounts.totalPaid - amounts.priceAfterDiscount - amounts.cleaningFee - amounts.taxes,
  };
}

/** Réduction applicable : jamais meilleure que celle d'origine pour des nuits déjà réservées. */
function discountPercents(stay: FrozenStay, oldNights: number, newNights: number) {
  const active = stay.listing.discounts.filter((d) => d.enabled && num(d.percentage) > 0);
  const current = Math.min(100, Math.max(0, ...active.filter((d) => newNights >= num(d.minNights)).map((d) => num(d.percentage))));
  const { basePrice, discountAmount } = stay.amounts;
  const original = basePrice > 0 ? (discountAmount / basePrice) * 100 : 0;
  const kept = newNights >= oldNights || active.length === 0 ? original : Math.min(original, current);
  return { kept, added: current };
}

/**
 * Nouveau prix après changement de dates : les nuits déjà réservées gardent leur prix, seules les
 * nuits ajoutées sont au prix du jour. Sous le seuil de nuits, la réduction d'origine est perdue.
 */
export function priceModifiedStay(
  stay: FrozenStay,
  newCheckIn: string,
  newCheckOut: string,
  priceForNight: (night: string) => number,
): BookingAmounts & { keptNights: number; addedNights: number } {
  const oldList = nightsList(stay.checkIn, stay.checkOut);
  const newList = nightsList(newCheckIn, newCheckOut);
  const oldNights = Math.max(1, oldList.length);
  if (newCheckIn === stay.checkIn && newCheckOut === stay.checkOut) {
    return { ...stay.amounts, keptNights: oldNights, addedNights: 0 };
  }
  const old = new Set(oldList);
  const added = newList.filter((n) => !old.has(n));
  const keptNights = newList.length - added.length;
  const pct = discountPercents(stay, oldNights, newList.length);
  const keptBase = (stay.amounts.basePrice / oldNights) * keptNights;
  const addedBase = added.reduce((sum, n) => sum + num(priceForNight(n)), 0);
  const basePrice = Math.round(keptBase + addedBase);
  const priceAfterDiscount = Math.round(keptBase * (1 - pct.kept / 100) + addedBase * (1 - pct.added / 100));
  const fees = modifiedFees(stay, oldNights, Math.max(1, newList.length));
  const total = Math.max(0, Math.round(priceAfterDiscount + fees.cleaningFee + fees.taxes + fees.extras));
  return {
    ...settleModifiedStay(stay, newCheckIn, newCheckOut, total),
    basePrice,
    discountAmount: basePrice - priceAfterDiscount,
    keptNights,
    addedNights: added.length,
  };
}

/**
 * Répartit le total accepté d'une réservation modifiée. Part du total (et non du prix actuel de
 * l'annonce) et garde le taux de commission d'origine.
 */
export function settleModifiedStay(stay: FrozenStay, newCheckIn: string, newCheckOut: string, total: number): BookingAmounts {
  const oldNights = nightsBetween(stay.checkIn, stay.checkOut);
  const newNights = nightsBetween(newCheckIn, newCheckOut);
  const fees = modifiedFees(stay, oldNights, newNights);
  let { cleaningFee, taxes, extras } = fees;
  if (cleaningFee + taxes + extras >= total) {
    cleaningFee = 0;
    taxes = 0;
    extras = 0;
  }
  const priceAfterDiscount = total - cleaningFee - taxes - extras;
  const pct = Math.min(99, discountPercents(stay, oldNights, newNights).kept);
  const basePrice = Math.round(priceAfterDiscount / (1 - pct / 100));
  const old = stay.amounts;
  const rate = old.priceAfterDiscount > 0 ? old.hostCommission / old.priceAfterDiscount : HOST_FEE_PERCENT / 100;
  const hostCommission = Math.round(priceAfterDiscount * rate);
  return {
    basePrice,
    discountAmount: basePrice - priceAfterDiscount,
    priceAfterDiscount,
    cleaningFee,
    taxes,
    serviceFee: Math.max(0, extras),
    hostCommission,
    hostNetAmount: priceAfterDiscount + cleaningFee + taxes - hostCommission,
    totalPaid: total,
  };
}

/** Ligne booking_calculation_details correspondant à ces montants. */
export function toCalculationDetailsRow(
  bookingId: string,
  a: BookingAmounts,
  meta: { nights: number; status: string; cleaningFee?: number | null; taxesPerNight?: number | null; freeCleaningMinDays?: number | null },
) {
  return {
    booking_id: bookingId,
    booking_type: 'property',
    base_price: Math.round(a.basePrice),
    price_after_discount: Math.round(a.priceAfterDiscount),
    discount_amount: Math.round(a.discountAmount),
    discount_applied: a.discountAmount > 0,
    original_total: Math.round(a.basePrice),
    discount_type: a.discountAmount > 0 ? 'normal' : null,
    service_fee: Math.round(a.serviceFee),
    service_fee_ht: Math.round(a.serviceFee),
    service_fee_vat: 0,
    host_commission: Math.round(a.hostCommission),
    host_commission_ht: Math.round(a.hostCommission),
    host_commission_vat: 0,
    effective_cleaning_fee: Math.round(a.cleaningFee),
    effective_taxes: Math.round(a.taxes),
    total_price: Math.round(a.totalPaid),
    host_net_amount: Math.round(a.hostNetAmount),
    calculation_snapshot: {
      serviceType: 'property',
      pricePerNight: Math.round(a.basePrice / meta.nights),
      nights: meta.nights,
      discountAmount: Math.round(a.discountAmount),
      cleaningFee: num(meta.cleaningFee),
      taxesPerNight: num(meta.taxesPerNight),
      freeCleaningMinDays: meta.freeCleaningMinDays ?? null,
      status: meta.status,
      commissionRates: {
        travelerFeePercent: a.priceAfterDiscount > 0 ? Math.round((a.serviceFee / a.priceAfterDiscount) * 100) : 0,
        hostFeePercent: a.priceAfterDiscount > 0 ? Math.round((a.hostCommission / a.priceAfterDiscount) * 100) : HOST_FEE_PERCENT,
      },
      paymentCurrency: 'XOF',
      paymentRate: null,
      calculatedAt: new Date().toISOString(),
    },
  };
}
