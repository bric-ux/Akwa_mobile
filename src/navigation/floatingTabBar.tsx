import React from 'react';
import { Animated, Dimensions, Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { tabBarCollapse, tabBarHidden } from './tabBarScroll';

/**
 * Menu du bas en pilule flottante, décollée du bord de l'écran, en verre flouté.
 * Elle rétrécit quand on fait défiler vers le bas et reprend sa taille en remontant
 * (voir tabBarScroll.ts). Posée par-dessus l'écran : les listes des écrans d'onglets
 * ajoutent TAB_BAR_SPACE_STYLE en bas pour que leur dernier élément passe au-dessus.
 */
const BAR_HEIGHT = 64;
const RADIUS = BAR_HEIGHT / 2;
const bottomInset = initialWindowMetrics?.insets.bottom ?? 0;
// Au-dessus de la barre d'accueil de l'iPhone, sans trop monter.
const BAR_BOTTOM = Math.max(Math.round(bottomInset * 0.7), 12);
// Presque toute la largeur sur téléphone (comme Instagram : ~73 pt par onglet sur 5),
// plafonnée sur tablette pour ne pas s'étirer.
const BAR_MAX_WIDTH = 560;
const screenWidth = Dimensions.get('window').width;
const SIDE = Math.max(12, Math.round((screenWidth - BAR_MAX_WIDTH) / 2));

function TabBarGlass() {
  return (
    <View style={styles.glass} pointerEvents="none">
      {Platform.OS === 'ios' || Platform.OS === 'web' ? (
        <BlurView intensity={55} tint="light" style={StyleSheet.absoluteFill} />
      ) : null}
      <View style={styles.glassTint} />
    </View>
  );
}

export const FLOATING_TAB_BAR_OPTIONS: BottomTabNavigationOptions = {
  tabBarBackground: () => <TabBarGlass />,
  tabBarStyle: {
    position: 'absolute',
    // start/end : sur téléphone, la barre de React Navigation est posée avec start: 0 et
    // end: 0, qui l'emportent sur left/right (elle prenait toute la largeur). left/right
    // restent pour le web.
    start: SIDE,
    end: SIDE,
    left: SIDE,
    right: SIDE,
    bottom: BAR_BOTTOM,
    height: BAR_HEIGHT,
    paddingTop: 5,
    paddingBottom: 5,
    paddingHorizontal: 2,
    borderRadius: RADIUS,
    borderTopWidth: 0,
    backgroundColor: 'transparent',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 10,
    transform: [
      {
        translateY: Animated.add(
          tabBarCollapse.interpolate({ inputRange: [0, 1], outputRange: [0, 10] }),
          tabBarHidden.interpolate({ inputRange: [0, 1], outputRange: [0, 140] }),
        ),
      },
      { scale: tabBarCollapse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.8] }) },
    ],
  } as any,
  tabBarItemStyle: { paddingHorizontal: 0 },
  tabBarLabelStyle: { fontSize: 11, marginTop: 2, letterSpacing: -0.1 },
};

/** Espace à laisser en bas d'une liste d'écran d'onglet pour passer au-dessus de la barre. */
export const TAB_BAR_SPACE = BAR_HEIGHT + BAR_BOTTOM + 16;
export const TAB_BAR_SPACE_STYLE = { paddingBottom: TAB_BAR_SPACE };

const styles = StyleSheet.create({
  glass: {
    ...StyleSheet.absoluteFill,
    borderRadius: RADIUS,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(15,23,42,0.08)',
  },
  glassTint: {
    ...StyleSheet.absoluteFill,
    // iOS et web : voile léger sur le flou. Android : verre dépoli sans flou natif.
    backgroundColor: Platform.OS === 'android' ? 'rgba(255,255,255,0.93)' : 'rgba(255,255,255,0.55)',
  },
});
