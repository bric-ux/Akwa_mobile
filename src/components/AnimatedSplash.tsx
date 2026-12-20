import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';

/**
 * Écran de démarrage : le logo fait de petits sauts, son ombre se resserre quand il monte,
 * et trois points aux couleurs d'AkwaHome ondulent dessous. Remplace la roue orange.
 * Sans animation si l'utilisateur a activé « Réduire les animations ».
 */
const GREEN = '#2E7D32';
const ORANGE = '#e67e22';

export default function AnimatedSplash() {
  const hop = useRef(new Animated.Value(0)).current;
  const intro = useRef(new Animated.Value(0)).current;
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const [still, setStill] = useState(false);

  useEffect(() => {
    let loops: Animated.CompositeAnimation[] = [];
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        if (reduce) {
          setStill(true);
          intro.setValue(1);
          return;
        }
        Animated.timing(intro, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        const hopLoop = Animated.loop(
          Animated.sequence([
            Animated.timing(hop, { toValue: 1, duration: 340, easing: Easing.out(Easing.quad), useNativeDriver: true }),
            Animated.timing(hop, { toValue: 0, duration: 340, easing: Easing.in(Easing.quad), useNativeDriver: true }),
            Animated.delay(260),
          ]),
        );
        const dotLoops = dots.map((d, i) =>
          Animated.loop(
            Animated.sequence([
              Animated.delay(i * 140),
              Animated.timing(d, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: true }),
              Animated.timing(d, { toValue: 0, duration: 300, easing: Easing.in(Easing.quad), useNativeDriver: true }),
              Animated.delay((2 - i) * 140 + 200),
            ]),
          ),
        );
        loops = [hopLoop, ...dotLoops];
        loops.forEach((l) => l.start());
      });
    return () => {
      cancelled = true;
      loops.forEach((l) => l.stop());
    };
  }, [hop, intro, dots]);

  const logoStyle = {
    opacity: intro,
    transform: [
      { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -22] }) },
      // petit écrasement au contact du sol, puis étirement en montant
      { scaleY: hop.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.96, 1.02, 1] }) },
      { scale: intro.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
    ],
  };
  const shadowStyle = {
    opacity: hop.interpolate({ inputRange: [0, 1], outputRange: [0.14, 0.05] }),
    transform: [{ scaleX: hop.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] }) }],
  };

  return (
    <View style={styles.container} accessibilityLabel="Chargement d’AkwaHome" accessible>
      <Animated.Image source={require('../../assets/icon.png')} style={[styles.logo, logoStyle]} resizeMode="contain" />
      <Animated.View style={[styles.shadow, shadowStyle]} />
      <View style={styles.dots}>
        {dots.map((d, i) => (
          <Animated.View
            key={i}
            style={[
              styles.dot,
              { backgroundColor: i === 1 ? ORANGE : GREEN },
              still
                ? null
                : {
                    opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
                    transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -7] }) }],
                  },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' },
  logo: { width: 150, height: 150 },
  shadow: { width: 78, height: 10, borderRadius: 5, backgroundColor: '#0f172a', marginTop: -10 },
  dots: { flexDirection: 'row', gap: 10, marginTop: 30, height: 18, alignItems: 'flex-end' },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
