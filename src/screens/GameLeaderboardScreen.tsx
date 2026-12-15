import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import GamePodium from '../components/game/GamePodium';
import GameRulesButton from '../components/game/GameRulesButton';
import { useNavigation } from '@react-navigation/native';
import GamePrizeCard from '../components/game/GamePrizeCard';
import { monthLabel } from '../games/gameConfig';
import {
  formatGameTime,
  gameDayLeaderboard,
  gameMonthLeaderboard,
  type DayLeaderboardRow,
  type MonthLeaderboardRow,
} from '../services/gameApi';

type Tab = 'month' | 'zip' | 'mot';

const GameLeaderboardScreen: React.FC = () => {
  const navigation = useNavigation();
  const [tab, setTab] = useState<Tab>('month');
  const [month, setMonth] = useState<MonthLeaderboardRow[] | null>(null);
  const [day, setDay] = useState<DayLeaderboardRow[] | null>(null);

  useEffect(() => {
    if (tab === 'month') {
      gameMonthLeaderboard().then(setMonth, () => setMonth([]));
    } else {
      gameDayLeaderboard(tab).then(setDay, () => setDay([]));
    }
  }, [tab]);

  const rows = tab === 'month' ? month : day;
  const label = monthLabel();

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.bar}>
        <TouchableOpacity style={styles.roundBtn} onPress={() => navigation.goBack()} accessibilityLabel="Retour">
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="trophy" size={18} color="#fbbf24" />
          <Text style={styles.barTitle}>Classement</Text>
        </View>
        <GameRulesButton />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <GamePrizeCard />
        <View style={styles.card}>
          <View style={styles.tabs}>
            {(
              [
                ['month', label.charAt(0).toUpperCase() + label.slice(1)],
                ['zip', 'Zip'],
                ['mot', 'Mot à Mot'],
              ] as [Tab, string][]
            ).map(([id, text]) => (
              <TouchableOpacity
                key={id}
                style={[styles.tab, tab === id && styles.tabActive]}
                onPress={() => {
                  if (id === 'month') setMonth(null);
                  else setDay(null);
                  setTab(id);
                }}
              >
                <Text style={[styles.tabText, tab === id && styles.tabTextActive]}>{text}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {tab !== 'month' && <Text style={styles.today}>{"Aujourd'hui"}</Text>}

          {!rows ? (
            <ActivityIndicator style={{ marginVertical: 24 }} color="#ea580c" />
          ) : rows.length === 0 ? (
            <Text style={styles.empty}>Pas encore de joueur classé.</Text>
          ) : tab === 'month' ? (
            <>
              <View style={{ paddingTop: 16, paddingBottom: 6 }}>
                <GamePodium rows={(rows as MonthLeaderboardRow[]).slice(0, 3)} />
              </View>
              {(rows as MonthLeaderboardRow[]).filter((r) => r.rank > 3 || r.is_me).map((r) => (
              <View key={`${r.rank}-${r.display_name}`} style={styles.row}>
                <Text style={styles.rank}>{r.rank}</Text>
                <Text style={[styles.name, r.is_me && styles.bold]} numberOfLines={1}>
                  {r.display_name}
                  {r.is_me ? ' (vous)' : ''}
                </Text>
                <Text style={styles.days}>{r.days_played} j</Text>
                <Text style={[styles.value, r.is_me && styles.bold]}>{r.points} pts</Text>
              </View>
              ))}
            </>
          ) : (
            (rows as DayLeaderboardRow[]).map((r) => (
              <View key={`${r.rank}-${r.display_name}-${r.time_ms}`} style={styles.row}>
                <Text style={styles.rank}>{r.rank}</Text>
                <Text style={[styles.name, r.is_me && styles.bold]} numberOfLines={1}>
                  {r.display_name}
                  {r.is_me ? ' (vous)' : ''}
                </Text>
                {r.perfect ? <Ionicons name="sparkles" size={13} color="#059669" /> : null}
                <Text style={[styles.value, r.is_me && styles.bold]}>{formatGameTime(r.time_ms)}</Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0f172a',
    marginHorizontal: 12,
    marginTop: 6,
    borderRadius: 18,
    padding: 8,
  },
  roundBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  barTitle: { color: '#fff', fontWeight: '900', fontSize: 18 },
  content: { padding: 16, paddingBottom: 40 },
  card: {
    marginTop: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 24,
    padding: 12,
  },
  tabs: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderRadius: 10, padding: 3 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  tabActive: { backgroundColor: '#fff' },
  tabText: { color: '#64748b', fontWeight: '600', fontSize: 13 },
  tabTextActive: { color: '#0f172a' },
  today: { fontSize: 12, color: '#64748b', marginTop: 10 },
  empty: { textAlign: 'center', color: '#64748b', paddingVertical: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  rank: { width: 26, textAlign: 'center', color: '#64748b' },
  name: { flex: 1, color: '#1e293b', fontSize: 14 },
  days: { fontSize: 12, color: '#94a3b8' },
  value: { minWidth: 60, textAlign: 'right', color: '#0f172a', fontSize: 14 },
  bold: { fontWeight: '700' },
});

export default GameLeaderboardScreen;
