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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import GameRulesButton from '../components/game/GameRulesButton';
import { checkStep, nextStepHint, WORD_LENGTH } from '../games/mot/wordLadder';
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
const ordinal = (i: number) => (i === 0 ? '1re' : `${i + 1}e`);

function Tiles({
  word,
  target,
  selected,
  onSelect,
  size = 'lg',
  goal,
}: {
  word: string;
  target?: string | null;
  selected?: number;
  onSelect?: (i: number) => void;
  size?: 'lg' | 'md' | 'sm';
  goal?: boolean;
}) {
  const dim = size === 'lg' ? 62 : size === 'md' ? 48 : 36;
  return (
    <View style={styles.tilesRow}>
      {Array.from({ length: WORD_LENGTH }).map((_, i) => {
        const letter = word[i] ?? '';
        const match = !goal && !!target && letter === target[i];
        return (
          <TouchableOpacity
            key={i}
            disabled={!onSelect}
            onPress={() => onSelect?.(i)}
            style={[
              styles.tile,
              { width: dim, height: dim, borderRadius: size === 'sm' ? 9 : 14, borderBottomWidth: size === 'sm' ? 2 : 4 },
              goal ? styles.tileGoal : match ? styles.tileMatch : styles.tileBase,
              selected === i && styles.tileSelected,
            ]}
          >
            <Text
              style={[
                styles.tileText,
                { fontSize: size === 'lg' ? 28 : size === 'md' ? 21 : 15 },
                (goal || match) && { color: '#fff' },
              ]}
            >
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
  /** Indice : 0 = rien, 1 = lettre à changer montrée, 2 = nouvelle lettre montrée. */
  const [hintLevel, setHintLevel] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  /** Indices vus pendant la partie : 15 s de pénalité chacun (comptés par le serveur). */
  const [hintsUsed, setHintsUsed] = useState(0);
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
    AsyncStorage.getItem(`mot_hints_${g.session_id}`)
      .then((v) => setHintsUsed(Number(v) || 0))
      .catch(() => {});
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
      setResult(await gameFinish({ sessionId: game.session_id, path, hints: hintsUsed }));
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
    setHint(null);
    setHintLevel(0);
    const nextLadder = [...ladder, next];
    setLadder(nextLadder);
    if (next === game.end_word) void finish(nextLadder);
  };

  const undo = () => {
    if (ladder.length <= 1) return;
    setLadder((l) => l.slice(0, -1));
    setMessage(null);
    setHint(null);
    setHintLevel(0);
  };

  /** 1er appui : quelle lettre changer ; 2e appui : par quelle lettre. */
  const showHint = () => {
    if (!game?.end_word) return;
    const current = ladder[ladder.length - 1];
    const next = nextStepHint(current, game.end_word, ladder);
    setMessage(null);
    if (!next) {
      setHint('Plus de chemin depuis ce mot : annulez le dernier mot.');
      return;
    }
    let pos = 0;
    while (pos < WORD_LENGTH && next[pos] === current[pos]) pos += 1;
    setSelected(pos);
    if (hintLevel < 2) {
      const used = hintsUsed + 1;
      setHintsUsed(used);
      if (game.session_id) AsyncStorage.setItem(`mot_hints_${game.session_id}`, String(used)).catch(() => {});
    }
    if (hintLevel === 0) {
      setHint(`Indice : changez la ${ordinal(pos)} lettre.`);
      setHintLevel(1);
    } else {
      setHint(`Indice : mettez « ${next[pos].toUpperCase()} » à la ${ordinal(pos)} lettre.`);
      setHintLevel(2);
    }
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
      <View style={styles.bar}>
        <TouchableOpacity style={styles.roundBtn} onPress={() => navigation.goBack()} accessibilityLabel="Retour">
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        {phase === 'playing' && game ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={styles.barPill}>
              <Ionicons name="timer-outline" size={15} color="#fff" />
              <Text style={styles.barPillText}>{formatGameTime(elapsed)}</Text>
            </View>
            <View style={styles.barPill}>
              <Text style={styles.barPillText}>
                {steps}/{game.min_steps}
              </Text>
            </View>
          </View>
        ) : (
          <Text style={styles.barTitle}>Mot à Mot</Text>
        )}
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <GameRulesButton />
          <TouchableOpacity
            style={styles.roundBtn}
            onPress={() => navigation.navigate('GameLeaderboard' as never)}
            accessibilityLabel="Classement"
          >
            <Ionicons name="trophy-outline" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      {phase === 'loading' && <ActivityIndicator style={{ marginTop: 48 }} color="#ea580c" />}

      {(phase === 'intro' || phase === 'error') && (
        <View style={styles.intro}>
          <Tiles word="????" />
          <View style={styles.dots}>
            <View style={[styles.dot, { opacity: 0.3 }]} />
            <View style={[styles.dot, { opacity: 0.6 }]} />
            <View style={styles.dot} />
          </View>
          <Tiles word="????" goal />
          <Text style={styles.introTitle}>Une lettre à la fois</Text>
          <Text style={styles.introSub}>
            Passez du mot de départ au mot orange en changeant une seule lettre à chaque coup. Chaque étape doit
            être un vrai mot. Bloqué ? « Indice » vous aide, contre 15 secondes.
          </Text>
          {message ? <Text style={styles.error}>{message}</Text> : null}
          <TouchableOpacity
            style={[styles.playBtn, (busy || phase === 'error') && { opacity: 0.5 }]}
            disabled={busy || phase === 'error'}
            onPress={begin}
          >
            <Ionicons name="play" size={20} color="#fff" />
            <Text style={styles.playBtnText}>Jouer</Text>
          </TouchableOpacity>
          <Text style={styles.credit}>Dictionnaire : Lexique 3 (lexique.org), CC BY-SA 4.0</Text>
        </View>
      )}

      {phase === 'playing' && game && (
        <View style={styles.playArea}>
          <ScrollView style={{ maxHeight: 140, flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
            {ladder.slice(0, -1).map((w, i) => (
              <Tiles key={`${w}-${i}`} word={w} target={game.end_word} size="sm" />
            ))}
          </ScrollView>

          <Animated.View style={{ transform: [{ translateX: shake }], marginTop: 8 }}>
            <Tiles word={ladder[ladder.length - 1]} target={game.end_word} selected={selected} onSelect={setSelected} />
          </Animated.View>
          {message ? (
            <Text style={styles.error}>{message}</Text>
          ) : (
            <Text style={styles.hintText}>{hint ?? 'Touchez une lettre, puis choisissez la nouvelle.'}</Text>
          )}
          <TouchableOpacity
            style={styles.hintBtn}
            onPress={showHint}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Indice"
          >
            <Ionicons name="bulb-outline" size={15} color="#9a3412" />
            <Text style={styles.hintBtnText}>
              {hintLevel === 1 ? 'Encore un indice' : 'Indice'}
              {hintLevel < 2 ? ' · +15 s' : ''}
            </Text>
          </TouchableOpacity>

          <View style={[styles.dots, { marginVertical: 4 }]}>
            <View style={[styles.dot, { width: 6, height: 6 }]} />
            <View style={[styles.dot, { width: 6, height: 6 }]} />
          </View>
          <Tiles word={game.end_word ?? ''} size="md" goal />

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
        <ScrollView contentContainerStyle={[styles.content, { alignItems: 'center' }]}>
          <View style={styles.trophy}>
            <Ionicons name="trophy" size={40} color="#fff" />
          </View>
          <Text style={styles.doneTime}>{formatGameTime(result.time_ms)}</Text>
          {hintsUsed > 0 && result.status === 'saved' ? (
            <Text style={styles.hintText}>
              dont {hintsUsed * 15} s d'indice{hintsUsed > 1 ? 's' : ''}
            </Text>
          ) : null}
          <View style={styles.pills}>
            <View style={[styles.pill, { backgroundColor: '#f1f5f9' }]}>
              <Text style={[styles.pillText, { color: '#334155' }]}>{result.steps} étapes</Text>
            </View>
            {result.rank ? (
              <View style={[styles.pill, { backgroundColor: '#fef3c7' }]}>
                <Text style={[styles.pillText, { color: '#92400e' }]}>#{result.rank} du jour</Text>
              </View>
            ) : null}
            {result.perfect ? (
              <View style={[styles.pill, { backgroundColor: '#d1fae5', flexDirection: 'row', gap: 4 }]}>
                <Ionicons name="sparkles" size={14} color="#047857" />
                <Text style={[styles.pillText, { color: '#047857' }]}>Parfait +5</Text>
              </View>
            ) : null}
          </View>

          {ladder.length > 1 && (
            <View style={{ gap: 6, marginTop: 18 }}>
              {ladder.map((w, i) => (
                <Tiles key={`${w}-${i}`} word={w} target={game.end_word} size="sm" />
              ))}
            </View>
          )}
          {result.solution && !result.perfect ? (
            <Text style={styles.shortest}>
              Plus court : <Text style={{ fontWeight: '800' }}>{result.solution.join(' · ').toUpperCase()}</Text>
            </Text>
          ) : null}

          {!user && (
            <TouchableOpacity
              style={styles.loginBtn}
              onPress={() => (navigation as any).navigate('Auth', { returnTo: 'GameHub' })}
            >
              <Text style={styles.loginText}>Se connecter pour gagner des points</Text>
            </TouchableOpacity>
          )}

          <View style={styles.doneActions}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={share}>
              <Ionicons name="share-social-outline" size={16} color="#0f172a" />
              <Text style={styles.secondaryBtnText}>Défier mes amis</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryBtn} onPress={() => navigation.navigate('GameHub' as never)}>
              <Text style={styles.primaryBtnText}>Autres jeux</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.credit}>Nouveau mot demain à minuit</Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  content: { padding: 16, paddingBottom: 40 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ea580c',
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
  barPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  barPillText: { color: '#fff', fontWeight: '800', fontVariant: ['tabular-nums'] },
  intro: { flex: 1, alignItems: 'center', paddingTop: 36, paddingHorizontal: 16 },
  dots: { alignItems: 'center', gap: 4, marginVertical: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#f97316' },
  introTitle: { fontSize: 24, fontWeight: '900', color: '#0f172a', marginTop: 24 },
  introSub: { fontSize: 15, color: '#475569', marginTop: 8, textAlign: 'center', lineHeight: 22, maxWidth: 320 },
  hintText: { textAlign: 'center', color: '#475569', fontSize: 13, marginTop: 6, minHeight: 18 },
  hintBtn: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#ffedd5',
  },
  hintBtnText: { fontSize: 13, fontWeight: '700', color: '#9a3412' },
  playBtn: {
    marginTop: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ea580c',
    borderRadius: 999,
    paddingHorizontal: 42,
    paddingVertical: 16,
    shadowColor: '#f97316',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  playBtnText: { color: '#fff', fontWeight: '900', fontSize: 18 },
  error: { textAlign: 'center', color: '#e11d48', fontWeight: '600', fontSize: 13, marginTop: 6, minHeight: 18 },
  credit: { textAlign: 'center', fontSize: 10, color: '#cbd5e1', marginTop: 24 },
  playArea: { flex: 1, paddingHorizontal: 10, paddingTop: 12 },
  tilesRow: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  tile: { alignItems: 'center', justifyContent: 'center' },
  tileBase: { backgroundColor: '#f1f5f9', borderBottomColor: '#cbd5e1' },
  tileMatch: { backgroundColor: '#34d399', borderBottomColor: '#059669' },
  tileGoal: { backgroundColor: '#ea580c', borderBottomColor: '#be123c' },
  tileSelected: { borderWidth: 3, borderColor: '#fb923c' },
  tileText: { fontWeight: '900', color: '#0f172a' },
  keyboard: {
    marginTop: 'auto',
    marginBottom: 8,
    gap: 6,
    backgroundColor: '#f1f5f9',
    borderRadius: 18,
    padding: 6,
  },
  keyRow: { flexDirection: 'row', justifyContent: 'center', gap: 4 },
  key: {
    flex: 1,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderBottomWidth: 2,
    borderBottomColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 16, fontWeight: '900', color: '#1e293b' },
  undoKey: { flex: 1.8, flexDirection: 'row', gap: 4, backgroundColor: '#e2e8f0', borderBottomColor: '#94a3b8' },
  undoText: { fontSize: 12, color: '#334155', fontWeight: '700' },
  trophy: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  doneTime: { fontSize: 48, fontWeight: '900', color: '#0f172a', marginTop: 8, fontVariant: ['tabular-nums'] },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 },
  pill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, alignItems: 'center' },
  pillText: { fontWeight: '800', fontSize: 13 },
  shortest: { fontSize: 12, color: '#64748b', marginTop: 12 },
  loginBtn: {
    marginTop: 20,
    alignSelf: 'stretch',
    backgroundColor: '#0f172a',
    borderRadius: 16,
    paddingVertical: 13,
    alignItems: 'center',
  },
  loginText: { color: '#fff', fontWeight: '800' },
  doneActions: { flexDirection: 'row', gap: 10, marginTop: 12, alignSelf: 'stretch' },
  secondaryBtn: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#fff',
    borderRadius: 16,
  },
  secondaryBtnText: { fontWeight: '800', color: '#0f172a' },
  primaryBtn: { flex: 1, height: 48, borderRadius: 16, backgroundColor: '#ea580c', alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '900' },
});

export default MotAMotScreen;
