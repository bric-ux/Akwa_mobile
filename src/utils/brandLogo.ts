import type { ImageSourcePropType } from 'react-native';

const logoDefault: ImageSourcePropType = require('../../assets/icon.png');
const logoNoel: ImageSourcePropType = require('../../assets/logo-noel.png');

/** Période des fêtes : du 1er décembre au 6 janvier inclus (heure du téléphone). */
export function isFestiveSeason(date: Date = new Date()): boolean {
  const month = date.getMonth(); // 0 = janvier
  return month === 11 || (month === 0 && date.getDate() <= 6);
}

/** Logo AkwaHome affiché dans l'application : avec un bonnet de Noël pendant les fêtes. */
export const akwaHomeLogo: ImageSourcePropType = isFestiveSeason() ? logoNoel : logoDefault;
