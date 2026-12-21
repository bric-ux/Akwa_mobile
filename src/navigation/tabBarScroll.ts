import { Animated, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/**
 * Taille de la pilule du menu du bas selon le défilement, comme sur Instagram :
 * on descend → elle rétrécit, on remonte (ou on revient en haut) → elle reprend sa taille.
 * 0 = taille normale, 1 = réduite.
 */
export const tabBarCollapse = new Animated.Value(0);

let collapsed = false;
let lastY = 0;
// Point où le sens du défilement a changé : on compte la distance depuis là,
// pour qu'un défilement lent finisse aussi par réduire ou agrandir la pilule.
let anchorY = 0;
let goingDown = true;

function setCollapsed(next: boolean) {
  if (next === collapsed) return;
  collapsed = next;
  Animated.spring(tabBarCollapse, {
    toValue: next ? 1 : 0,
    useNativeDriver: true,
    speed: 16,
    bounciness: 5,
  }).start();
}

/** Remet la pilule à sa taille normale (changement d'onglet, retour sur un écran). */
export function expandTabBar() {
  lastY = 0;
  anchorY = 0;
  setCollapsed(false);
}

/** À brancher sur onScroll des listes des écrans d'onglets (avec scrollEventThrottle={16}). */
export function onTabScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
  const y = e.nativeEvent.contentOffset.y;
  const down = y > lastY;
  if (y !== lastY && down !== goingDown) {
    goingDown = down;
    anchorY = lastY;
  }
  lastY = y;
  if (y < 40) setCollapsed(false);
  else if (goingDown && y - anchorY > 24) setCollapsed(true);
  else if (!goingDown && anchorY - y > 16) setCollapsed(false);
}

export const TAB_SCREEN_LISTENERS = { focus: expandTabBar };

/**
 * Pilule cachée (glissée sous le bord de l'écran) pendant qu'un panneau posé dans l'écran
 * est ouvert, pour qu'elle ne recouvre pas ses boutons du bas. 0 = visible, 1 = cachée.
 */
export const tabBarHidden = new Animated.Value(0);
let hideCount = 0;

/** À appeler avec true à l'ouverture du panneau et false à sa fermeture. */
export function setTabBarHidden(hidden: boolean) {
  hideCount = Math.max(0, hideCount + (hidden ? 1 : -1));
  Animated.timing(tabBarHidden, {
    toValue: hideCount > 0 ? 1 : 0,
    duration: 220,
    useNativeDriver: true,
  }).start();
}
