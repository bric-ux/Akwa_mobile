import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GAME_PRIZE, daysLeftInMonth, monthLabel } from '../../games/gameConfig';

/** Lot du mois (aligné sur le site). */
const GamePrizeCard: React.FC = () => {
  const days = daysLeftInMonth();
  return (
    <View style={styles.card}>
      <View style={styles.icon}>
        <Ionicons name="gift" size={20} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>{GAME_PRIZE.title}</Text>
        <Text style={styles.text}>pour le n°1 de {monthLabel()}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.days}>{days}</Text>
        <Text style={styles.text}>jours</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#f59e0b',
    borderRadius: 24,
    padding: 14,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15, fontWeight: '900', color: '#fff' },
  text: { fontSize: 12, color: 'rgba(255,255,255,0.9)' },
  days: { fontSize: 24, fontWeight: '900', color: '#fff', lineHeight: 26 },
});

export default GamePrizeCard;
