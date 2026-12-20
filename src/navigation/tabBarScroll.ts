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
