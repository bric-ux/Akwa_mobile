import { Platform } from 'react-native';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';

/**
 * Menu du bas : barre flottante arrondie, détachée des bords (même forme que le site mobile,
 * src/lib/bottomNav.ts de cote-d-ivoire-stays).
 *
 * La barre est posée par-dessus (position absolue) pour que le tour et le dessous gardent
 * le fond gris des écrans au lieu d'une bande blanche ; l'écran reçoit en échange une marge
 * basse de la hauteur de la barre, donc aucun contenu n'est caché dessous.
 */
const SCREEN_BG = '#f8f9fa'; // fond des écrans d'onglets (HomeScreen, MyBookingsScreen…)
const BAR_HEIGHT = 70;
const GAP = Platform.OS === 'android' ? 10 : 6;
const bottomInset = initialWindowMetrics?.insets.bottom ?? 0;

export const FLOATING_TAB_BAR_OPTIONS: BottomTabNavigationOptions = {
  sceneStyle: { backgroundColor: SCREEN_BG, paddingBottom: BAR_HEIGHT + GAP + bottomInset },
  tabBarStyle: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: bottomInset + GAP,
    // Hauteur et remplissage fixés ici : la zone système est sous la barre, pas dedans.
    height: BAR_HEIGHT,
    paddingTop: 7,
    paddingBottom: 9,
    borderRadius: 26,
    borderTopWidth: 1,
    borderWidth: 1,
    borderColor: 'rgba(226,232,240,0.9)',
    backgroundColor: '#ffffff',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 10,
  },
  tabBarItemStyle: { paddingHorizontal: 0 },
  tabBarLabelStyle: { fontSize: 10, marginTop: 1, letterSpacing: -0.1 },
};
