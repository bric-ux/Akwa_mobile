/**
 * Calendrier hôte « un toucher = une nuit » : calcule les écritures dans blocked_dates
 * (nuits bloquées, fin INCLUSIVE — voir blockedNights.ts) pour fermer et rouvrir des nuits.
 * Même fichier côté site (src/lib/nightChanges.ts).
 */

export type BlockedRow = { id: string; start_date: string; end_date: string; reason?: string | null };

/** Blocage importé d'Airbnb, Booking… : jamais modifié à la main ici. */
export const isSyncedBlock = (row: { reason?: string | null }) => String(row.reason || '').startsWith('Synchronisation');

const addDays = (day: string, n: number): string => {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** Toutes les nuits d'une plage [start, end] (fin inclusive). */
export const nightsOf = (start: string, end: string): string[] => {
  const out: string[] = [];
  for (let d = start.slice(0, 10); d <= end.slice(0, 10) && out.length < 4000; d = addDays(d, 1)) out.push(d);
  return out;
};

/** Regroupe des nuits en plages continues (fin inclusive). */
export const toRanges = (nights: Iterable<string>): { start: string; end: string }[] => {
  const sorted = Array.from(new Set(nights)).sort();
  const ranges: { start: string; end: string }[] = [];
  for (const n of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && addDays(last.end, 1) === n) last.end = n;
    else ranges.push({ start: n, end: n });
  }
  return ranges;
};

/** Nuits fermées à la main par l'hôte (hors imports), nuit → ligne. */
export const manualClosedNights = (rows: BlockedRow[]): Map<string, BlockedRow> => {
  const map = new Map<string, BlockedRow>();
  for (const r of rows) {
    if (isSyncedBlock(r)) continue;
    for (const n of nightsOf(r.start_date, r.end_date)) map.set(n, r);
  }
  return map;
};

export type NightPlan = {
  deleteIds: string[];
  inserts: { start_date: string; end_date: string; reason: string | null }[];
};

/**
 * toClose : nuits libres à fermer. toOpen : nuits fermées à la main à rouvrir.
 * Une période touchée par une réouverture est supprimée puis recréée sans les nuits rouvertes
 * (avec sa raison d'origine).
 */
export const planNightChanges = (rows: BlockedRow[], toClose: Iterable<string>, toOpen: Iterable<string>): NightPlan => {
  const open = new Set(toOpen);
  const deleteIds: string[] = [];
  const inserts: NightPlan['inserts'] = [];
  for (const r of rows) {
    if (isSyncedBlock(r)) continue;
    const nights = nightsOf(r.start_date, r.end_date);
    if (!nights.some((n) => open.has(n))) continue;
    deleteIds.push(r.id);
    for (const g of toRanges(nights.filter((n) => !open.has(n)))) {
      inserts.push({ start_date: g.start, end_date: g.end, reason: r.reason ?? null });
    }
  }
  for (const g of toRanges(toClose)) inserts.push({ start_date: g.start, end_date: g.end, reason: null });
  return { deleteIds, inserts };
};

/** Raccourcis de « Fermer plusieurs jours » à partir d'aujourd'hui (nuits, fin inclusive). */
export const periodShortcuts = (today: string, monthStart: string) => {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = dimanche
  const toFriday = (5 - dow + 7) % 7;
  const friday = dow === 6 ? addDays(today, -1) : addDays(today, toFriday);
  const weekendStart = friday < today ? today : friday;
  const nextMonday = addDays(today, ((8 - dow) % 7) || 7);
  const [my, mm] = monthStart.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(my, mm, 0)).toISOString().slice(0, 10);
  const monthFrom = monthStart > today ? monthStart : today;
  return {
    weekend: { start: weekendStart, end: addDays(friday, 1) },
    nextWeek: { start: nextMonday, end: addDays(nextMonday, 6) },
    month: { start: monthFrom, end: monthEnd },
  };
};

export { addDays as addNightDays };
