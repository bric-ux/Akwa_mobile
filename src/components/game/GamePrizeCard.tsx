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
        <Ionicons name="gift-outline" size={20} color="#ea580c" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>
          Lot de {monthLabel()} : {GAME_PRIZE.title.toLowerCase()}
        </Text>
        <Text style={styles.text}>
          {GAME_PRIZE.description} Fin du classement dans {days} jour{days > 1 ? 's' : ''}.
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#fed7aa',
    backgroundColor: '#fff7ed',
    borderRadius: 16,
    padding: 14,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  text: { fontSize: 12, color: '#475569', marginTop: 2 },
});

export default GamePrizeCard;
