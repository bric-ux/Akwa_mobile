import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import GamePodium from '../components/game/GamePodium';
import GameRulesButton from '../components/game/GameRulesButton';
import { daysLeftInMonth, monthLabel } from '../games/gameConfig';
import { useAuth } from '../services/AuthContext';
import {
  formatGameTime,
  gameClaimAnonymous,
  gameMonthLeaderboard,
  gameMyStatus,
  type GameStatus,
  type GameTodayState,
  type MonthLeaderboardRow,
} from '../services/gameApi';

function ZipArt() {
  const dots: Record<number, string> = { 0: '1', 5: '2', 10: '3', 15: '4' };
  const path = [1, 2, 6, 9, 13, 14];
  return (
    <View style={styles.artGrid}>
      {Array.from({ length: 16 }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.artCell,
            {
              backgroundColor: dots[i]
                ? '#fff'
                : path.includes(i)
                  ? 'rgba(255,255,255,0.45)'
                  : 'rgba(255,255,255,0.15)',
            },
          ]}
        >
          {dots[i] ? <Text style={[styles.artText, { color: '#0f766e' }]}>{dots[i]}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function MotArt() {
  const rows = ['MAIS', 'MOIS', 'MOTS'];
  return (
    <View style={{ gap: 4 }}>
      {rows.map((w, r) => (
        <View key={w} style={{ flexDirection: 'row', gap: 4 }}>
          {w.split('').map((l, i) => (
            <View
              key={i}
              style={[styles.artCell, { backgroundColor: r === rows.length - 1 ? '#fff' : 'rgba(255,255,255,0.25)' }]}
            >
              <Text style={[styles.artText, { color: r === rows.length - 1 ? '#ea580c' : '#fff' }]}>{l}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function GameTile({
  title,
  tagline,
  today,
  color,
  art,
  onPress,
}: {
  title: string;
  tagline: string;
  today?: GameTodayState;
  color: string;
  art: React.ReactNode;
  onPress: () => void;
}) {
  const done = !!today?.finished;
  return (
    <TouchableOpacity style={[styles.tile, { backgroundColor: color }]} activeOpacity={0.9} onPress={onPress}>
      <View style={styles.tileGlow} />
      <View style={{ alignItems: 'flex-end' }}>{art}</View>
      <View>
        <Text style={styles.tileTitle}>{title}</Text>
        <Text style={styles.tileTag}>{tagline}</Text>
        <View style={[styles.tileBtn, done ? styles.tileBtnDone : null]}>
          <Ionicons name={done ? 'checkmark' : 'play'} size={14} color={done ? '#fff' : '#0f172a'} />
          <Text style={[styles.tileBtnText, done && { color: '#fff' }]}>
            {done ? formatGameTime(today?.time_ms) : today ? 'Reprendre' : 'Jouer'}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const GameHubScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user } = useAuth();
  const [status, setStatus] = useState<GameStatus | null>(null);
  const [top, setTop] = useState<MonthLeaderboardRow[]>([]);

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

  const days = daysLeftInMonth();

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <View style={styles.heroGlow} />
          <View style={styles.heroGlow2} />
          <View style={styles.heroTop}>
            <TouchableOpacity style={styles.roundBtn} onPress={() => navigation.goBack()} accessibilityLabel="Retour">
              <Ionicons name="arrow-back" size={20} color="#fff" />
            </TouchableOpacity>
            <GameRulesButton />
          </View>
          <Text style={styles.heroTitle}>AkwaHome Game</Text>
          <View style={styles.prize}>
            <View style={styles.prizeIcon}>
              <Ionicons name="gift" size={22} color="#0f172a" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.prizeTitle}>Une nuit offerte</Text>
              <Text style={styles.prizeSub}>pour le n°1 de {monthLabel()}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.prizeDays}>{days}</Text>
              <Text style={styles.prizeSub}>jours</Text>
            </View>
          </View>
          {user ? (
            <View style={styles.stats}>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{status?.month_points ?? 0}</Text>
                <Text style={styles.statLabel}>points</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{status?.month_rank ? `#${status.month_rank}` : '—'}</Text>
                <Text style={styles.statLabel}>classement</Text>
              </View>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.loginBtn}
              onPress={() => (navigation as any).navigate('Auth', { returnTo: 'GameHub' })}
            >
              <Text style={styles.loginText}>Se connecter pour gagner</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.tiles}>
          <GameTile
            title="Zip"
            tagline="Relie les chiffres"
            today={status?.today.zip}
            color="#0d9488"
            art={<ZipArt />}
            onPress={() => navigation.navigate('ZipGame' as never)}
          />
          <GameTile
            title="Mot à Mot"
            tagline="Une lettre à la fois"
            today={status?.today.mot}
            color="#ea580c"
            art={<MotArt />}
            onPress={() => navigation.navigate('MotAMot' as never)}
          />
        </View>

        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="trophy" size={16} color="#f59e0b" />
              <Text style={styles.cardTitle}>Top du mois</Text>
            </View>
            <TouchableOpacity style={styles.seeAll} onPress={() => navigation.navigate('GameLeaderboard' as never)}>
              <Text style={styles.seeAllText}>Voir tout</Text>
            </TouchableOpacity>
          </View>
          {top.length === 0 ? (
            <Text style={styles.empty}>{"Personne au podium. Ta place t'attend !"}</Text>
          ) : (
            <GamePodium rows={top.slice(0, 3)} />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  content: { padding: 16, paddingBottom: 40 },
  hero: { backgroundColor: '#0f172a', borderRadius: 26, padding: 18, overflow: 'hidden' },
  heroGlow: {
    position: 'absolute',
    right: -60,
    bottom: -80,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: '#c2410c',
    opacity: 0.55,
  },
  heroGlow2: {
    position: 'absolute',
    right: -20,
    top: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#f97316',
    opacity: 0.25,
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between' },
  roundBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { color: '#fff', fontSize: 30, fontWeight: '900', marginTop: 12 },
  prize: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 18,
    padding: 12,
    marginTop: 12,
  },
  prizeIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#fbbf24',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prizeTitle: { color: '#fff', fontWeight: '800', fontSize: 15 },
  prizeSub: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  prizeDays: { color: '#fff', fontWeight: '900', fontSize: 24, lineHeight: 26 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 10 },
  stat: { flex: 1, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 16, paddingVertical: 8, alignItems: 'center' },
  statValue: { color: '#fff', fontWeight: '900', fontSize: 22 },
  statLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 11 },
  loginBtn: { marginTop: 10, backgroundColor: '#fff', borderRadius: 16, paddingVertical: 12, alignItems: 'center' },
  loginText: { fontWeight: '800', color: '#0f172a' },
  tiles: { flexDirection: 'row', gap: 12, marginTop: 14 },
  tile: {
    flex: 1,
    aspectRatio: 0.8,
    borderRadius: 24,
    padding: 14,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  tileGlow: {
    position: 'absolute',
    left: -40,
    bottom: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: '#000',
    opacity: 0.12,
  },
  tileTitle: { color: '#fff', fontSize: 19, fontWeight: '900' },
  tileTag: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  tileBtn: {
    marginTop: 10,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  tileBtnDone: { backgroundColor: 'rgba(255,255,255,0.22)' },
  tileBtnText: { fontWeight: '800', color: '#0f172a', fontSize: 13 },
  artGrid: { width: 112, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  artCell: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  artText: { fontSize: 11, fontWeight: '900' },
  card: {
    marginTop: 14,
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: '#f1f5f9',
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardTitle: { fontWeight: '900', fontSize: 16, color: '#0f172a' },
  seeAll: { backgroundColor: '#f1f5f9', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  seeAllText: { fontSize: 12, fontWeight: '800', color: '#334155' },
  empty: { textAlign: 'center', color: '#64748b', paddingVertical: 12 },
});

export default GameHubScreen;
