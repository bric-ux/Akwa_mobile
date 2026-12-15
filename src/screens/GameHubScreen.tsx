import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import GameHeader from '../components/game/GameHeader';
import GamePrizeCard from '../components/game/GamePrizeCard';
import { GAME_POINTS_RULES, GAME_RULES_TEXT, monthLabel } from '../games/gameConfig';
import { getDailyPuzzle } from '../games/zip/puzzles';
import { useAuth } from '../services/AuthContext';
import {
  formatGameTime,
  gameClaimAnonymous,
  gameMonthLeaderboard,
  gameMyStatus,
  type GameId,
  type GameStatus,
  type MonthLeaderboardRow,
} from '../services/gameApi';

const GAMES: { id: GameId; title: string; subtitle: string; screen: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { id: 'zip', title: 'Zip du jour', subtitle: "Reliez les cases dans l'ordre.", screen: 'ZipGame', icon: 'grid-outline' },
  { id: 'mot', title: 'Mot à Mot', subtitle: "Passez d'un mot à l'autre, une lettre à la fois.", screen: 'MotAMot', icon: 'git-commit-outline' },
];

const GameHubScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user } = useAuth();
  const [status, setStatus] = useState<GameStatus | null>(null);
  const [top, setTop] = useState<MonthLeaderboardRow[]>([]);
  const [showRules, setShowRules] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (user ? gameClaimAnonymous() : Promise.resolve())
        .then(() => Promise.all([gameMyStatus(), gameMonthLeaderboard()]))
        .then(([s, l]) => {
          if (!alive) return;
          setStatus(s);
          setTop(l);
        })
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [user]),
  );

  const podium = top.filter((r) => r.rank <= 5);
  const me = top.find((r) => r.is_me);
  const zipTheme = getDailyPuzzle().theme;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <GameHeader title="AkwaHome Game" subtitle="Deux défis par jour" showLeaderboard />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.intro}>Des points chaque jour. Une nuit offerte chaque mois.</Text>
        <GamePrizeCard />

        <View style={{ gap: 10, marginTop: 16 }}>
          {GAMES.map((g) => {
            const today = status?.today[g.id];
            const done = !!today?.finished;
            return (
              <TouchableOpacity
                key={g.id}
                style={styles.gameCard}
                activeOpacity={0.85}
                onPress={() => navigation.navigate(g.screen as never)}
              >
                <View style={[styles.gameIcon, done && { backgroundColor: '#ecfdf5' }]}>
                  <Ionicons name={done ? 'checkmark-circle' : g.icon} size={22} color={done ? '#059669' : '#334155'} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.gameTitle}>{g.title}</Text>
                  <Text style={styles.gameSub} numberOfLines={1}>
                    {done
                      ? `Terminé en ${formatGameTime(today?.time_ms)}${today?.perfect ? ' · Parfait' : ''}`
                      : g.id === 'zip'
                        ? `${zipTheme} · ${g.subtitle}`
                        : g.subtitle}
                  </Text>
                </View>
                <View style={[styles.pill, done ? styles.pillDone : styles.pillPlay]}>
                  <Text style={[styles.pillText, done && { color: '#64748b' }]}>
                    {done ? 'Fait' : today ? 'Reprendre' : 'Jouer'}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Classement de {monthLabel()}</Text>
            <TouchableOpacity onPress={() => navigation.navigate('GameLeaderboard' as never)}>
              <Text style={styles.link}>Tout voir</Text>
            </TouchableOpacity>
          </View>

          {user ? (
            <View style={styles.stats}>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{status?.month_points ?? 0}</Text>
                <Text style={styles.statLabel}>points</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{status?.month_rank ? `${status.month_rank}e` : '—'}</Text>
                <Text style={styles.statLabel}>sur {status?.players_month ?? 0} joueurs</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{status?.days_played ?? 0}</Text>
                <Text style={styles.statLabel}>jours joués</Text>
              </View>
            </View>
          ) : (
            <View style={styles.loginBox}>
              <Text style={styles.loginText}>
                Jouez sans compte, mais connectez-vous pour gagner des points et la nuit offerte.
              </Text>
              <TouchableOpacity
                style={styles.loginBtn}
                onPress={() => (navigation as any).navigate('Auth', { returnTo: 'GameHub' })}
              >
                <Text style={styles.loginBtnText}>Se connecter</Text>
              </TouchableOpacity>
            </View>
          )}

          {podium.length === 0 ? (
            <Text style={styles.empty}>{"Personne n'a encore joué ce mois-ci. Soyez le premier !"}</Text>
          ) : (
            [...podium, ...(me && me.rank > 5 ? [me] : [])].map((r) => (
              <View key={`${r.rank}-${r.display_name}`} style={styles.row}>
                <Text style={styles.rank}>{r.rank}</Text>
                <Text style={[styles.name, r.is_me && styles.bold]} numberOfLines={1}>
                  {r.display_name}
                  {r.is_me ? ' (vous)' : ''}
                </Text>
                <Text style={[styles.points, r.is_me && styles.bold]}>{r.points} pts</Text>
              </View>
            ))
          )}
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { marginBottom: 6 }]}>Comment gagner des points</Text>
          {GAME_POINTS_RULES.map((r) => (
            <View key={r.label} style={styles.ruleRow}>
              <Text style={styles.ruleLabel}>{r.label}</Text>
              <Text style={styles.rulePts}>{r.points}</Text>
            </View>
          ))}
        </View>

        <TouchableOpacity style={styles.section} onPress={() => setShowRules((v) => !v)} activeOpacity={0.8}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Règlement</Text>
            <Ionicons name={showRules ? 'chevron-up' : 'chevron-down'} size={18} color="#64748b" />
          </View>
          {showRules &&
            GAME_RULES_TEXT.map((t) => (
              <Text key={t} style={styles.ruleText}>
                • {t}
              </Text>
            ))}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  content: { padding: 16, paddingBottom: 40 },
  intro: { fontSize: 14, color: '#64748b', marginBottom: 12 },
  gameCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 14,
  },
  gameIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gameTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  gameSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  pill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  pillPlay: { backgroundColor: '#ea580c' },
  pillDone: { backgroundColor: '#f1f5f9' },
  pillText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  section: {
    marginTop: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 14,
  },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  link: { fontSize: 12, fontWeight: '600', color: '#c2410c' },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  stat: { flex: 1, backgroundColor: '#f8fafc', borderRadius: 12, paddingVertical: 8, alignItems: 'center' },
  statValue: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  statLabel: { fontSize: 11, color: '#64748b' },
  loginBox: { backgroundColor: '#fff7ed', borderRadius: 12, padding: 12, marginBottom: 8 },
  loginText: { fontSize: 13, color: '#334155' },
  loginBtn: { marginTop: 8, backgroundColor: '#ea580c', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  loginBtnText: { color: '#fff', fontWeight: '700' },
  empty: { textAlign: 'center', color: '#64748b', fontSize: 13, paddingVertical: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
    gap: 10,
  },
  rank: { width: 24, textAlign: 'center', color: '#64748b' },
  name: { flex: 1, color: '#1e293b', fontSize: 14 },
  points: { color: '#0f172a', fontSize: 14 },
  bold: { fontWeight: '700' },
  ruleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
  },
  ruleLabel: { flex: 1, color: '#475569', fontSize: 13 },
  rulePts: { fontWeight: '700', color: '#0f172a', fontSize: 13 },
  ruleText: { fontSize: 13, color: '#475569', marginTop: 4 },
});

export default GameHubScreen;
