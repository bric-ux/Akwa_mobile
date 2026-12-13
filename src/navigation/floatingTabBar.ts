import { Platform } from 'react-native';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';

/**
 * Menu du bas : barre flottante arrondie, détachée des bords (même forme que le site mobile,
 * src/lib/bottomNav.ts de cote-d-ivoire-stays). La barre reste dans le flux (pas en absolu) :
 * aucun écran n'a de contenu caché dessous.
 */
const bottomInset = initialWindowMetrics?.insets.bottom ?? 0;

export const FLOATING_TAB_BAR_OPTIONS: BottomTabNavigationOptions = {
  tabBarStyle: {
    marginHorizontal: 10,
    // Hauteur et remplissage fixés ici : la zone système est dans la marge, pas dans la barre.
    marginBottom: bottomInset + (Platform.OS === 'android' ? 10 : 6),
    height: 70,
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
