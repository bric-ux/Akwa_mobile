/** AkwaHome Game : réglages partagés (lot du mois, barème des points). */

export const GAME_PRIZE = {
  title: 'Une nuit offerte',
  description: 'Le 1er du classement du mois gagne une nuit dans une résidence AkwaHome.',
};

export const GAME_POINTS_RULES: { label: string; points: string }[] = [
  { label: 'Défi terminé (par jeu)', points: '+10' },
  { label: '1er / 2e / 3e du jour', points: '+10 / +7 / +5' },
  { label: 'Du 4e au 10e du jour', points: '+3' },
  { label: 'Parfait : Mot à Mot au plus court sans indice, Zip sans indice', points: '+5' },
  { label: 'Jours de suite (à partir du 2e jour)', points: '+1 à +5' },
];

export const GAME_RULES_TEXT = [
  'Deux défis par jour, les mêmes pour tout le monde. Une seule partie par défi et par jour.',
  'Le chrono démarre quand vous appuyez sur « Commencer » et il est mesuré par nos serveurs.',
  'Mot à Mot : chaque indice ajoute 15 secondes à votre temps.',
  'Seuls les joueurs connectés gagnent des points. Les parties jouées avant de vous connecter sur le même appareil sont ajoutées à votre compte.',
  "En cas d'égalité, le joueur qui a joué le plus de jours passe devant, puis le meilleur temps total.",
  "Le gagnant est contacté par AkwaHome en début de mois suivant. La nuit est à réserver dans les 3 mois, selon les disponibilités. Les comptes de l'équipe AkwaHome ne sont pas classés.",
];

/** Nombre de jours avant la fin du mois (Abidjan = UTC). */
export function daysLeftInMonth(now = new Date()): number {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86_400_000));
}

export function monthLabel(now = new Date()): string {
  return now.toLocaleDateString('fr-FR', { month: 'long', timeZone: 'Africa/Abidjan' });
}
