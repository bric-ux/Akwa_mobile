import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import GameHeader from '../components/game/GameHeader';
import { checkStep, WORD_LENGTH } from '../games/mot/wordLadder';
import { useAuth } from '../services/AuthContext';
import {
  formatGameTime,
  gameClaimAnonymous,
  gameFinish,
  gameMyStatus,
  gameStart,
  serverErrorMessage,
  type GameFinishResult,
  type GameStartResult,
} from '../services/gameApi';

type Phase = 'loading' | 'intro' | 'playing' | 'done' | 'error';
const ROWS = ['azertyuiop', 'qsdfghjklm', 'wxcvbn'];

function Tiles({
  word,
  target,
  selected,
  onSelect,
  small,
}: {
  word: string;
  target?: string | null;
  selected?: number;
  onSelect?: (i: number) => void;
  small?: boolean;
}) {
  return (
    <View style={styles.tilesRow}>
      {Array.from({ length: WORD_LENGTH }).map((_, i) => {
        const letter = word[i] ?? '';
        const match = !!target && letter === target[i];
        return (
          <TouchableOpacity
            key={i}
            disabled={!onSelect}
            onPress={() => onSelect?.(i)}
            style={[
              small ? styles.tileSm : styles.tile,
              match && styles.tileMatch,
              selected === i && styles.tileSelected,
            ]}
          >
            <Text style={[small ? styles.tileTextSm : styles.tileText, match && { color: '#065f46' }]}>
              {letter.toUpperCase()}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const MotAMotScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user } = useAuth();
  const [phase, setPhase] = useState<Phase>('loading');
  const [game, setGame] = useState<GameStartResult | null>(null);
  const [ladder, setLadder] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<GameFinishResult | null>(null);
  const [busy, setBusy] = useState(false);
  const startRef = useRef(0);
  const [shake] = useState(() => new Animated.Value(0));

  const applyStart = useCallback((g: GameStartResult) => {
    setGame(g);
    if (g.finished) {
      setLadder(g.path ?? []);
      setResult({
        status: 'already_finished',
        time_ms: g.time_ms ?? 0,
        steps: g.steps,
        perfect: g.perfect,
        rank: null,
        min_steps: g.min_steps,
        solution: g.solution,
      });
      setPhase('done');
      return;
    }
    setLadder([g.start_word ?? '']);
    startRef.current = Date.now() - (g.elapsed_ms ?? 0);
    setPhase('playing');
  }, []);

  useEffect(() => {
    let alive = true;
    (user ? gameClaimAnonymous() : Promise.resolve())
      .then(() => gameMyStatus())
      .then(async (status) => {
        if (!alive) return;
        if (status.today.mot) applyStart(await gameStart('mot'));
        else setPhase('intro');
      })
      .catch(() => alive && setPhase('intro'));
    return () => {
      alive = false;
    };
  }, [applyStart, user]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const t = setInterval(() => setElapsed(Date.now() - startRef.current), 250);
    return () => clearInterval(t);
  }, [phase]);

  const begin = async () => {
    setBusy(true);
    try {
      applyStart(await gameStart('mot'));
    } catch (err) {
      setMessage(serverErrorMessage(err));
      setPhase('error');
    } finally {
      setBusy(false);
    }
  };

  const finish = async (path: string[]) => {
    if (!game) return;
    setBusy(true);
    try {
      setResult(await gameFinish({ sessionId: game.session_id, path }));
      setPhase('done');
    } catch (err) {
      setMessage(serverErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const flash = (msg: string) => {
    setMessage(msg);
    Animated.sequence([
      Animated.timing(shake, { toValue: 8, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -8, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true }),
    ]).start();
  };

  const playLetter = (letter: string) => {
    if (phase !== 'playing' || busy || !game?.end_word) return;
    const current = ladder[ladder.length - 1];
    const next = current.slice(0, selected) + letter + current.slice(selected + 1);
    if (next === current) return;
    const check = checkStep(current, next, ladder);
    if (!check.ok) {
      flash(check.reason ?? '');
      return;
    }
    setMessage(null);
    const nextLadder = [...ladder, next];
    setLadder(nextLadder);
    if (next === game.end_word) void finish(nextLadder);
  };

  const undo = () => {
    if (ladder.length <= 1) return;
    setLadder((l) => l.slice(0, -1));
    setMessage(null);
  };

  const share = () => {
    if (!result || !game) return;
    void Share.share({
      message: `Mot à Mot AkwaHome : ${game.start_word?.toUpperCase()} → ${game.end_word?.toUpperCase()} en ${result.steps} étapes, ${formatGameTime(result.time_ms)}${result.perfect ? ' (Parfait)' : ''}. À vous de jouer !\nhttps://www.akwahome.com/game/mot-a-mot`,
    });
  };

  const steps = Math.max(0, ladder.length - 1);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <GameHeader title="Mot à Mot" subtitle="Une lettre à la fois" showLeaderboard />

      {phase === 'loading' && <ActivityIndicator style={{ marginTop: 48 }} color="#ea580c" />}

      {(phase === 'intro' || phase === 'error') && (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Comment jouer</Text>
            <View style={{ alignItems: 'center', marginVertical: 12, gap: 2 }}>
              <Text style={styles.example}>PORT</Text>
              <Ionicons name="arrow-down" size={12} color="#94a3b8" />
              <Text style={styles.example}>
                P<Text style={{ color: '#ea580c' }}>A</Text>RT
              </Text>
              <Ionicons name="arrow-down" size={12} color="#94a3b8" />
              <Text style={styles.example}>
                PA<Text style={{ color: '#ea580c' }}>I</Text>T
              </Text>
            </View>
            {[
              'Touchez une lettre du mot, puis la nouvelle lettre sur le clavier.',
              'Chaque étape doit être un vrai mot de 4 lettres (accents ignorés).',
              'Les lettres déjà bien placées passent en vert.',
              'Le chrono démarre quand vous appuyez sur « Commencer ». Finir au plus court rapporte le bonus Parfait.',
            ].map((t) => (
              <Text key={t} style={styles.bullet}>
                • {t}
              </Text>
            ))}
            {message ? <Text style={styles.error}>{message}</Text> : null}
            <TouchableOpacity
              style={[styles.primaryBtn, (busy || phase === 'error') && { opacity: 0.5 }]}
              disabled={busy || phase === 'error'}
              onPress={begin}
            >
              <Text style={styles.primaryBtnText}>Commencer</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.credit}>Dictionnaire : Lexique 3 (www.lexique.org), licence CC BY-SA 4.0.</Text>
        </ScrollView>
      )}

      {phase === 'playing' && game && (
        <View style={styles.playArea}>
          <View style={styles.badges}>
            <View style={styles.timer}>
              <Ionicons name="timer-outline" size={14} color="#c2410c" />
              <Text style={styles.timerText}>{formatGameTime(elapsed)}</Text>
            </View>
            <View style={styles.stepsBadge}>
              <Text style={styles.stepsText}>
                {steps} étape{steps > 1 ? 's' : ''} · au mieux {game.min_steps}
              </Text>
            </View>
          </View>

          <ScrollView style={{ maxHeight: 150, flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
            {ladder.slice(0, -1).map((w, i) => (
              <Tiles key={`${w}-${i}`} word={w} target={game.end_word} small />
            ))}
          </ScrollView>

          <Animated.View style={{ transform: [{ translateX: shake }], marginTop: 8 }}>
            <Tiles word={ladder[ladder.length - 1]} target={game.end_word} selected={selected} onSelect={setSelected} />
          </Animated.View>
          <Text style={styles.error}>{message ?? ' '}</Text>

          <Text style={styles.arrival}>ARRIVÉE</Text>
          <Tiles word={game.end_word ?? ''} small />

          <View style={styles.keyboard}>
            {ROWS.map((row, i) => (
              <View key={row} style={styles.keyRow}>
                {row.split('').map((l) => (
                  <TouchableOpacity key={l} style={styles.key} disabled={busy} onPress={() => playLetter(l)}>
                    <Text style={styles.keyText}>{l.toUpperCase()}</Text>
                  </TouchableOpacity>
                ))}
                {i === 2 && (
                  <TouchableOpacity
                    style={[styles.key, styles.undoKey, ladder.length <= 1 && { opacity: 0.4 }]}
                    disabled={busy || ladder.length <= 1}
                    onPress={undo}
                    accessibilityLabel="Annuler le dernier mot"
                  >
                    <Ionicons name="backspace-outline" size={16} color="#334155" />
                    <Text style={styles.undoText}>Annuler</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        </View>
      )}

      {phase === 'done' && game && result && (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={[styles.card, { alignItems: 'center' }]}>
            <Ionicons name="trophy-outline" size={32} color="#f97316" />
            <Text style={styles.doneWords}>
              {game.start_word?.toUpperCase()} → {game.end_word?.toUpperCase()}
            </Text>
            <Text style={styles.doneTime}>{formatGameTime(result.time_ms)}</Text>
            <Text style={styles.doneMeta}>
              {result.steps} étapes{result.min_steps ? ` · au mieux ${result.min_steps}` : ''}
              {result.rank ? ` · ${result.rank}e du jour` : ''}
            </Text>
            {result.perfect && (
              <View style={styles.perfect}>
                <Ionicons name="sparkles" size={14} color="#047857" />
                <Text style={styles.perfectText}>Parfait : +5 points</Text>
              </View>
            )}
          </View>

          {ladder.length > 1 && (
            <View style={[styles.card, { marginTop: 12 }]}>
              <Text style={styles.cardTitle}>Votre échelle</Text>
              <Text style={styles.ladderText}>{ladder.join(' → ').toUpperCase()}</Text>
              {result.solution && !result.perfect ? (
                <>
                  <Text style={[styles.cardTitle, { marginTop: 10 }]}>Le chemin le plus court</Text>
                  <Text style={[styles.ladderText, { color: '#64748b' }]}>
                    {result.solution.join(' → ').toUpperCase()}
                  </Text>
                </>
              ) : null}
            </View>
          )}

          {!user && (
            <View style={[styles.card, styles.loginCard]}>
              <Text style={styles.bullet}>
                Créez un compte ou connectez-vous pour gagner des points et jouer pour la nuit offerte. Votre partie du
                jour sera ajoutée à votre compte.
              </Text>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => (navigation as any).navigate('Auth', { returnTo: 'GameHub' })}
              >
                <Text style={styles.primaryBtnText}>Se connecter</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={share}>
              <Ionicons name="share-social-outline" size={16} color="#0f172a" />
              <Text style={styles.secondaryBtnText}>Défier mes amis</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
              onPress={() => navigation.navigate('GameHub' as never)}
            >
              <Text style={styles.primaryBtnText}>Autres défis</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.credit}>{"Nouveau défi chaque jour à minuit (heure d'Abidjan)."}</Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  content: { padding: 16, paddingBottom: 40 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 16, padding: 16 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  example: { fontSize: 15, fontWeight: '700', letterSpacing: 5, color: '#334155' },
  bullet: { fontSize: 13, color: '#475569', marginTop: 4, lineHeight: 19 },
  error: { textAlign: 'center', color: '#dc2626', fontSize: 13, marginTop: 6, minHeight: 18 },
  primaryBtn: {
    marginTop: 14,
    backgroundColor: '#ea580c',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  secondaryBtnText: { fontWeight: '600', color: '#0f172a' },
  credit: { textAlign: 'center', fontSize: 11, color: '#94a3b8', marginTop: 20 },
  playArea: { flex: 1, paddingHorizontal: 12, paddingTop: 12 },
  badges: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 10 },
  timer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff7ed',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  timerText: { fontWeight: '700', color: '#c2410c' },
  stepsBadge: { backgroundColor: '#f1f5f9', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  stepsText: { color: '#475569', fontSize: 13 },
  tilesRow: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  tile: {
    width: 56,
    height: 56,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileSm: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileMatch: { backgroundColor: '#ecfdf5', borderColor: '#6ee7b7' },
  tileSelected: { borderColor: '#f97316', borderWidth: 2 },
  tileText: { fontSize: 24, fontWeight: '800', color: '#0f172a' },
  tileTextSm: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  arrival: { textAlign: 'center', fontSize: 11, color: '#94a3b8', letterSpacing: 1, marginBottom: 4 },
  keyboard: { marginTop: 'auto', paddingBottom: 8, gap: 6 },
  keyRow: { flexDirection: 'row', justifyContent: 'center', gap: 4 },
  key: {
    flex: 1,
    height: 48,
    borderRadius: 6,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 16, fontWeight: '700', color: '#1e293b' },
  undoKey: { flex: 1.8, flexDirection: 'row', gap: 4, backgroundColor: '#e2e8f0' },
  undoText: { fontSize: 12, color: '#334155', fontWeight: '600' },
  doneWords: { fontWeight: '700', color: '#0f172a', marginTop: 6 },
  doneTime: { fontSize: 32, fontWeight: '800', color: '#ea580c', marginTop: 2 },
  doneMeta: { fontSize: 13, color: '#475569', marginTop: 2 },
  perfect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ecfdf5',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginTop: 10,
  },
  perfectText: { color: '#047857', fontWeight: '700', fontSize: 13 },
  ladderText: { fontSize: 13, color: '#334155', marginTop: 4, letterSpacing: 1 },
  loginCard: { marginTop: 12, backgroundColor: '#fff7ed', borderColor: '#fed7aa' },
});

export default MotAMotScreen;
