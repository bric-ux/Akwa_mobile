import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';

/** Aperçu passé par la carte touchée : la fiche s'ouvre déjà avec sa photo et son titre. */
export type PropertyPreview = { title?: string; cover?: string };

const { width: screenWidth } = Dimensions.get('window');
const GAP = 12;
const PAD = 16;
const TILE = (screenWidth - PAD * 2 - GAP * 2) / 3;

/**
 * Silhouette de la fiche logement pendant son chargement : même disposition que la page
 * (bascule Grille/Catégories, grille de photos, carte d'infos), pour qu'elle ne saute pas
 * à l'arrivée des données. Les blocs gris respirent doucement (immobiles si
 * « Réduire les animations » est activé).
 */
export default function PropertyDetailsSkeleton({ preview }: { preview?: PropertyPreview }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0, duration: 750, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [pulse]);

  const breathe = { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }) };
  const Block = ({ style }: { style: object }) => <Animated.View style={[styles.block, style, breathe]} />;

  return (
    <View style={styles.root} accessibilityLabel="Chargement du logement" accessibilityRole="progressbar">
      <View style={styles.header}>
        <Block style={styles.toggle} />
      </View>
      <View style={styles.grid}>
        {Array.from({ length: 6 }).map((_, i) =>
          i === 0 && preview?.cover ? (
            <Image
              key={i}
              source={{ uri: preview.cover }}
              style={styles.tile}
              contentFit="cover"
              transition={180}
              cachePolicy="memory-disk"
            />
          ) : (
            <Block key={i} style={styles.tile} />
          ),
        )}
      </View>
      <View style={styles.card}>
        {preview?.title ? (
          <Text style={styles.title} numberOfLines={2}>
            {preview.title}
          </Text>
        ) : (
          <Block style={[styles.line, { width: '78%', height: 24, marginBottom: 16 }]} />
        )}
        <Block style={[styles.line, { width: '58%' }]} />
        <Block style={[styles.line, { width: '42%', height: 26, marginTop: 6, marginBottom: 26 }]} />
        <Block style={[styles.line, { width: '50%', height: 18 }]} />
        <Block style={[styles.line, { width: '100%' }]} />
        <Block style={[styles.line, { width: '92%' }]} />
        <Block style={[styles.line, { width: '64%' }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  block: { backgroundColor: '#eceff3' },
  header: {
    paddingHorizontal: 20,
    paddingTop: 28,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    alignItems: 'flex-end',
  },
  toggle: { width: 190, height: 36, borderRadius: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, padding: PAD },
  tile: { width: TILE, height: TILE, borderRadius: 10, backgroundColor: '#eceff3' },
  card: {
    flex: 1,
    marginTop: 4,
    paddingHorizontal: 20,
    paddingTop: 22,
    backgroundColor: '#fff',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 4,
  },
  title: { fontSize: 24, fontWeight: 'bold', color: '#2c3e50', marginBottom: 14 },
  line: { height: 14, borderRadius: 7, marginBottom: 12 },
});
