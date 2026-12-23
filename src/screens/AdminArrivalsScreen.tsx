import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../services/supabase';

type Row = {
  booking_id: string;
  booking_code: string | null;
  property_title: string | null;
  check_in_date: string;
  check_out_date: string;
  check_in_time: string | null;
  guest_name: string | null;
  host_name: string | null;
  guest_status: 'arrived' | 'problem' | null;
  guest_note: string | null;
  guest_answered_at: string | null;
  host_status: 'arrived' | 'problem' | null;
  host_note: string | null;
  host_answered_at: string | null;
  guest_push_sent_at: string | null;
  host_push_sent_at: string | null;
};
type Mode = 'off' | 'team' | 'all';
type Filter = 'all' | 'problem' | 'waiting' | 'ok';

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'off', label: 'Coupé', hint: 'Aucune notification envoyée.' },
  { id: 'team', label: 'Équipe', hint: 'Seulement les réservations où un admin est voyageur ou hôte (tests).' },
  { id: 'all', label: 'Tous', hint: 'Tous les voyageurs et hôtes, 2 h après l’heure d’arrivée.' },
];

const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtAt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

function StatusPill({ who, status, at, pushAt }: { who: string; status: Row['guest_status']; at: string | null; pushAt: string | null }) {
  const cfg =
    status === 'arrived'
      ? { bg: '#EEF7EE', fg: '#2E7D32', icon: 'checkmark-circle' as const, txt: 'Arrivé' }
      : status === 'problem'
        ? { bg: '#FDEEEE', fg: '#C62828', icon: 'alert-circle' as const, txt: 'Problème' }
        : { bg: '#F3EFE9', fg: '#7A6A5A', icon: 'time-outline' as const, txt: pushAt ? 'Sans réponse' : 'Pas encore demandé' };
  return (
    <View style={[styles.pill, { backgroundColor: cfg.bg }]}>
      <Ionicons name={cfg.icon} size={14} color={cfg.fg} />
      <Text style={[styles.pillText, { color: cfg.fg }]}>
        {who} · {cfg.txt}
        {at ? ` · ${fmtAt(at)}` : ''}
      </Text>
    </View>
  );
}

export default function AdminArrivalsScreen() {
  const navigation = useNavigation<any>();
  const [rows, setRows] = useState<Row[]>([]);
  const [mode, setMode] = useState<Mode | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(async () => {
    const [{ data, error }, { data: s }] = await Promise.all([
      supabase.rpc('admin_arrival_checks', { p_days: 14 }),
      supabase.from('arrival_check_settings').select('mode').maybeSingle(),
    ]);
    if (error) Alert.alert('Chargement impossible', error.message);
    setRows((data as Row[]) ?? []);
    setMode(((s as any)?.mode as Mode) ?? null);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changeMode = (m: Mode) => {
    if (m === mode) return;
    const go = async () => {
      const { error } = await supabase.rpc('admin_set_arrival_check_mode', { p_mode: m });
      if (error) Alert.alert('Erreur', error.message);
      else setMode(m);
    };
    if (m === 'all') {
      Alert.alert('Envoyer à tous ?', 'Tous les voyageurs et hôtes recevront la notification le jour de l’arrivée.', [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Activer', onPress: go },
      ]);
    } else void go();
  };

  const counts = useMemo(() => {
    const c = { problem: 0, waiting: 0, ok: 0 };
    for (const r of rows) {
      if (r.guest_status === 'problem' || r.host_status === 'problem') c.problem += 1;
      else if (r.guest_status === 'arrived' || r.host_status === 'arrived') c.ok += 1;
      else c.waiting += 1;
    }
    return c;
  }, [rows]);

  const shown = rows.filter((r) => {
    const problem = r.guest_status === 'problem' || r.host_status === 'problem';
    const ok = !problem && (r.guest_status === 'arrived' || r.host_status === 'arrived');
    if (filter === 'problem') return problem;
    if (filter === 'ok') return ok;
    if (filter === 'waiting') return !problem && !ok;
    return true;
  });

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}>
          <Ionicons name="arrow-back" size={24} color="#222" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Arrivées</Text>
        <View style={{ width: 24 }} />
      </View>
      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color="#FF7A1A" />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}
        >
          <Text style={styles.section}>Notifications d’arrivée</Text>
          <View style={styles.modes}>
            {MODES.map((m) => (
              <TouchableOpacity key={m.id} style={[styles.mode, mode === m.id && styles.modeOn]} onPress={() => changeMode(m.id)}>
                <Text style={[styles.modeText, mode === m.id && styles.modeTextOn]}>{m.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.hint}>{MODES.find((m) => m.id === mode)?.hint ?? ''}</Text>

          <View style={styles.filters}>
            {([
              ['all', `Toutes · ${rows.length}`],
              ['problem', `Problèmes · ${counts.problem}`],
              ['waiting', `Sans réponse · ${counts.waiting}`],
              ['ok', `Confirmées · ${counts.ok}`],
            ] as [Filter, string][]).map(([id, label]) => (
              <TouchableOpacity key={id} style={[styles.filter, filter === id && styles.filterOn]} onPress={() => setFilter(id)}>
                <Text style={[styles.filterText, filter === id && styles.filterTextOn]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {shown.length === 0 ? <Text style={styles.empty}>Aucune arrivée sur les 14 derniers jours.</Text> : null}
          {shown.map((r) => (
            <View key={r.booking_id} style={styles.card}>
              <Text style={styles.title} numberOfLines={1}>{r.property_title}</Text>
              <Text style={styles.meta}>
                {fmtDay(r.check_in_date)}
                {r.check_in_time ? ` · ${r.check_in_time}` : ''}
                {r.booking_code ? ` · ${r.booking_code}` : ''}
              </Text>
              <Text style={styles.meta}>Voyageur : {r.guest_name || '—'} · Hôte : {r.host_name || '—'}</Text>
              <View style={{ gap: 6, marginTop: 8 }}>
                <StatusPill who="Voyageur" status={r.guest_status} at={r.guest_answered_at} pushAt={r.guest_push_sent_at} />
                {r.guest_note ? <Text style={styles.note}>« {r.guest_note} »</Text> : null}
                <StatusPill who="Hôte" status={r.host_status} at={r.host_answered_at} pushAt={r.host_push_sent_at} />
                {r.host_note ? <Text style={styles.note}>« {r.host_note} »</Text> : null}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FBF8F3' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#24170B' },
  section: { fontSize: 13, fontWeight: '700', color: '#7A6A5A', textTransform: 'uppercase', marginBottom: 8 },
  modes: { flexDirection: 'row', backgroundColor: '#EFE9E1', borderRadius: 12, padding: 3 },
  mode: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 10 },
  modeOn: { backgroundColor: '#fff' },
  modeText: { fontSize: 14, color: '#7A6A5A', fontWeight: '600' },
  modeTextOn: { color: '#24170B' },
  hint: { fontSize: 12, color: '#7A6A5A', marginTop: 6, marginBottom: 16 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  filter: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: '#E5DED4', backgroundColor: '#fff' },
  filterOn: { backgroundColor: '#24170B', borderColor: '#24170B' },
  filterText: { fontSize: 13, color: '#24170B' },
  filterTextOn: { color: '#fff', fontWeight: '600' },
  empty: { textAlign: 'center', color: '#7A6A5A', marginTop: 30 },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#EEE7DD' },
  title: { fontSize: 15, fontWeight: '700', color: '#24170B' },
  meta: { fontSize: 13, color: '#7A6A5A', marginTop: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '600' },
  note: { fontSize: 13, color: '#5A4A3A', marginLeft: 4 },
});
