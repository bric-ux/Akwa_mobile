import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { MonthLeaderboardRow } from '../../services/gameApi';

const HEIGHTS = [64, 96, 48];
const COLORS = ['#cbd5e1', '#fbbf24', '#fdba74'];
const PLACES = [2, 1, 3];

/** Podium des 3 premiers du mois (aligné sur le site). */
const GamePodium: React.FC<{ rows: MonthLeaderboardRow[] }> = ({ rows }) => {
  const order = [rows[1], rows[0], rows[2]];
  return (
    <View style={styles.wrap}>
      {order.map((r, i) => (
        <View key={i} style={styles.col}>
          {r ? (
            <>
              {i === 1 ? <Ionicons name="trophy" size={18} color="#f59e0b" /> : null}
              <View style={[styles.avatar, { backgroundColor: COLORS[i] }]}>
                <Text style={styles.avatarText}>{r.display_name.charAt(0)}</Text>
              </View>
              <Text style={styles.name} numberOfLines={1}>
                {r.display_name}
              </Text>
              <Text style={styles.pts}>{r.points} pts</Text>
            </>
          ) : (
            <View style={[styles.avatar, styles.empty]} />
          )}
          <View style={[styles.block, { height: HEIGHTS[i], backgroundColor: COLORS[i] }]}>
            <Text style={styles.place}>{PLACES[i]}</Text>
          </View>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 8 },
  col: { width: 96, alignItems: 'center' },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  avatarText: { color: '#fff', fontWeight: '900' },
  empty: { backgroundColor: 'transparent', borderWidth: 2, borderStyle: 'dashed', borderColor: '#e2e8f0' },
  name: { fontSize: 12, fontWeight: '700', color: '#1e293b', maxWidth: 96 },
  pts: { fontSize: 11, color: '#64748b' },
  block: {
    width: '100%',
    marginTop: 4,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    alignItems: 'center',
    paddingTop: 4,
  },
  place: { color: '#fff', fontWeight: '900', fontSize: 18 },
});

export default GamePodium;
