import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { daysLeftInMonth } from '../../games/gameConfig';
import { HOME_EXPLORE_HORIZONTAL_GUTTER } from '../../constants/homeExploreLayout';

/** Échelle animée en boucle : une seule lettre change à chaque étape (mots acceptés par le jeu). */
const LADDER = ['MAIS', 'MOIS', 'MOTS', 'MATS'];

/** Mise en avant d'AkwaHome Game sur l'accueil (alignée sur HomeGameBanner du site). */
const HomeGameCard: React.FC = () => {
  const navigation = useNavigation();
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => (s + 1) % LADDER.length), 1400);
    return () => clearInterval(t);
  }, []);
  const word = LADDER[step];
  const prev = LADDER[(step + LADDER.length - 1) % LADDER.length];
  const days = daysLeftInMonth();

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.9}
      onPress={() => navigation.navigate('GameHub' as never)}
      accessibilityRole="button"
      accessibilityLabel="AkwaHome Game. Une nuit offerte à gagner. Jouer"
    >
      <View style={styles.glow} />
      <View style={styles.glow2} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.badge}>
          <Ionicons name="gift" size={12} color="#0f172a" />
          <Text style={styles.badgeText}>UNE NUIT OFFERTE</Text>
        </View>
        <Text style={styles.title} numberOfLines={1}>
          AkwaHome Game
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          2 défis par jour · {days} j restants
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 8 }}>
        <View style={styles.tiles}>
          {word.split('').map((l, i) => {
            const changed = l !== prev[i];
            return (
              <View key={i} style={[styles.tile, changed ? styles.tileOn : styles.tileOff]}>
                <Text style={[styles.tileText, changed && { color: '#0f172a' }]}>{l}</Text>
              </View>
            );
          })}
        </View>
        <View style={styles.play}>
          <Ionicons name="play" size={14} color="#0f172a" />
          <Text style={styles.playText}>Jouer</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    marginHorizontal: HOME_EXPLORE_HORIZONTAL_GUTTER,
    marginVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0f172a',
    borderRadius: 24,
    padding: 16,
    overflow: 'hidden',
  },
  glow: {
    position: 'absolute',
    right: -40,
    bottom: -60,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: '#c2410c',
    opacity: 0.55,
  },
  glow2: {
    position: 'absolute',
    right: -10,
    top: -50,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#f97316',
    opacity: 0.25,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: '#fbbf24',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { fontSize: 10, fontWeight: '900', color: '#0f172a', letterSpacing: 0.5 },
  title: { color: '#fff', fontSize: 18, fontWeight: '900', marginTop: 8 },
  meta: { color: 'rgba(255,255,255,0.75)', fontSize: 12 },
  tiles: { flexDirection: 'row', gap: 4 },
  tile: {
    width: 30,
    height: 32,
    borderRadius: 8,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileOn: { backgroundColor: '#fcd34d', borderBottomColor: '#d97706' },
  tileOff: { backgroundColor: 'rgba(255,255,255,0.15)', borderBottomColor: 'rgba(255,255,255,0.3)' },
  tileText: { color: '#fff', fontWeight: '900', fontSize: 15 },
  play: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  playText: { fontWeight: '900', color: '#0f172a', fontSize: 14 },
});

export default HomeGameCard;
