/**
 * Logements — dates bloquées (table blocked_dates) : on bloque des NUITS.
 *
 * En base, start_date..end_date liste les nuits bloquées, fin INCLUSIVE :
 * end_date est la dernière nuit bloquée, le lendemain est libre pour une arrivée.
 * Ex. : l'hôte bloque « du 21 au 22 » → start_date = 21, end_date = 21 (une nuit).
 * Même convention que l'import iCal (DTEND − 1), l'export iCal (+1) et les fonctions SQL.
 *
 * Les véhicules ne sont PAS concernés : vehicle_blocked_dates reste en jours.
 */

/** YYYY-MM-DD : composantes locales pour un Date, 10 premiers caractères pour une chaîne. */
export const toDayStr = (value: Date | string): string => {
  if (typeof value === 'string') return value.slice(0, 10);
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/** Ajoute n jours à une date YYYY-MM-DD (calcul en UTC, sans effet de fuseau). */
export const addDaysStr = (dayStr: string, n: number): string => {
  const [y, m, d] = dayStr.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return date.toISOString().slice(0, 10);
};

/** Date locale (minuit) à partir de YYYY-MM-DD, pour l'affichage. */
export const parseDayStr = (dayStr: string): Date => {
  const [y, m, d] = dayStr.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * Sélection hôte (jour d'arrivée → jour de départ) vers la dernière nuit bloquée.
 * Départ = arrivée (un seul jour touché) → une nuit.
 */
export const lastBlockedNight = (startDay: string, departureDay: string): string =>
  departureDay > startDay ? addDaysStr(departureDay, -1) : startDay;

/** Jour de départ correspondant à une plage bloquée (lendemain de la dernière nuit). */
export const departureAfterBlock = (endDate: string): string => addDaysStr(endDate, 1);

/** Nombre de nuits d'une plage bloquée stockée (fin inclusive). */
export const blockedNightsCount = (startDate: string, endDate: string): number =>
  Math.round((parseDayStr(endDate).getTime() - parseDayStr(startDate).getTime()) / 86400000) + 1;

/** Un séjour [arrivée, départ) chevauche-t-il des nuits bloquées [start, end] ? */
export const stayOverlapsBlockedNights = (
  checkIn: Date | string,
  checkOut: Date | string,
  blockStart: string,
  blockEnd: string
): boolean => {
  const ci = toDayStr(checkIn);
  const co = toDayStr(checkOut);
  return ci <= toDayStr(blockEnd) && co > toDayStr(blockStart);
};

/** Deux plages de nuits bloquées (fins inclusives) se chevauchent-elles ? */
export const blockedRangesOverlap = (aStart: string, aEnd: string, bStart: string, bEnd: string): boolean =>
  toDayStr(aStart) <= toDayStr(bEnd) && toDayStr(aEnd) >= toDayStr(bStart);
