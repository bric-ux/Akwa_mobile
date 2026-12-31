import { useEffect, useState } from 'react';

/**
 * Fenêtre de fête (ex. Noël) ouverte au tap sur une notification `type: 'seasonal'`.
 * Petit état global : la notification peut arriver avant que la fenêtre soit montée (ouverture à froid).
 */
let pending: string | null = null;
const listeners = new Set<(campaign: string | null) => void>();

export function showSeasonalPopup(campaign: string) {
  pending = campaign;
  listeners.forEach((l) => l(campaign));
}

export function closeSeasonalPopup() {
  pending = null;
  listeners.forEach((l) => l(null));
}

/** Nouvel An : surprise NewYearPopup ; les autres campagnes gardent la fenêtre de Noël. */
export const isNewYearCampaign = (campaign: string | null) => !!campaign && campaign.startsWith('nouvel-an');

/** Campagne à afficher (null : aucune). */
export function useSeasonalCampaign(): string | null {
  const [campaign, setCampaign] = useState<string | null>(pending);
  useEffect(() => {
    listeners.add(setCampaign);
    setCampaign(pending);
    return () => {
      listeners.delete(setCampaign);
    };
  }, []);
  return campaign;
}
