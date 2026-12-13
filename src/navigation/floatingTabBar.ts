import { initialWindowMetrics } from 'react-native-safe-area-context';
import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';

/**
 * Menu du bas : collé au bas de l'écran, coins du haut arrondis (même forme que le site
 * mobile, src/lib/bottomNav.ts de cote-d-ivoire-stays).
 *
 * La barre est posée par-dessus l'écran (position absolue) : le contenu défile derrière
 * les coins arrondis. Les listes des écrans d'onglets ajoutent
 * TAB_BAR_SPACE_STYLE en bas pour que leur dernier élément remonte au-dessus de la barre.
 */
const BAR_HEIGHT = 58;
const bottomInset = initialWindowMetrics?.insets.bottom ?? 0;
// Sous les onglets, seulement la moitié de la zone système (barre d'accueil de l'iPhone) :
// la zone entière laissait une bande blanche trop haute.
const bottomSpace = Math.round(bottomInset * 0.5);

export const FLOATING_TAB_BAR_OPTIONS: BottomTabNavigationOptions = {
  tabBarStyle: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    // Collée au bas de l'écran : la zone système (barre d'accueil) est comprise dans la barre.
    height: BAR_HEIGHT + bottomSpace,
    paddingTop: 6,
    paddingBottom: 6 + bottomSpace,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: 'rgba(226,232,240,0.9)',
    backgroundColor: '#ffffff',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 12,
  },
  tabBarItemStyle: { paddingHorizontal: 0 },
  tabBarLabelStyle: { fontSize: 10, marginTop: 1, letterSpacing: -0.1 },
};

/** Espace à laisser en bas d'une liste d'écran d'onglet pour passer au-dessus de la barre. */
export const TAB_BAR_SPACE = BAR_HEIGHT + bottomSpace + 12;
export const TAB_BAR_SPACE_STYLE = { paddingBottom: TAB_BAR_SPACE };
