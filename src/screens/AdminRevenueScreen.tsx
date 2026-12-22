import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { formatPrice } from '../utils/priceCalculator';
import { getCommissionRates } from '../lib/commissions';

/**
 * Revenus AkwaHome = ce que garde AkwaHome sur chaque séjour réel (prix payé − part de l'hôte).
 * - Réservations annulées, tests de l'équipe et annonces de l'équipe : exclus.
 * - « Encaissé » : payé en ligne (Wave / carte), ou commission espèces déjà réglée par l'hôte.
 * - « À recevoir » : séjour payé en espèces, commission que l'hôte n'a pas encore reversée.
 * Chargement groupé (une requête par table), au lieu de deux requêtes par réservation.
 */

type Kind = 'property' | 'vehicle';
type Collect = 'all' | 'to_collect' | 'collected';
type Period = 'all' | 'month' | 'quarter' | 'year';

type Row = {
  kind: Kind;
  id: string;
  title: string;
  start: string | null;
  end: string | null;
  status: string;
  cash: boolean;
  total: number;
  revenue: number;
  estimated: boolean;
  collected: number;
  toCollect: number;
  upcoming: boolean;
  guestName: string;
  hostName: string;
  hostPhone: string;
};

const GREEN = '#2E7D32';
const INK = '#0f172a';
const MUTED = '#64748b';
const PAID = ['completed', 'succeeded', 'paid'];

const name = (p?: any) => [p?.first_name, p?.last_name].filter(Boolean).join(' ').trim() || '—';
const fmtDate = (d: string | null) =>
  d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

async function inChunks<T>(ids: string[], run: (part: string[]) => PromiseLike<{ data: any }>): Promise<T[]> {
  const out: T[] = [];
  const uniq = Array.from(new Set(ids.filter(Boolean)));
  const parts: string[][] = [];
  for (let i = 0; i < uniq.length; i += 150) parts.push(uniq.slice(i, i + 150));
  const res = await Promise.all(parts.map((p) => run(p)));
  for (const r of res) out.push(...(((r?.data as T[]) || []) as T[]));
  return out;
}

const AdminRevenueScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [kind, setKind] = useState<'all' | Kind>('all');
  const [collect, setCollect] = useState<Collect>('all');
  const [period, setPeriod] = useState<Period>('all');
  const [selected, setSelected] = useState<Row | null>(null);

  const load = useCallback(async () => {
    const [props, vehs, roles, admins, excluded] = await Promise.all([
      supabase
        .from('bookings')
        .select('id, check_in_date, check_out_date, total_price, host_net_amount, status, payment_method, guest_id, properties!inner(title, host_id)')
        .in('status', ['confirmed', 'completed']),
      supabase
        .from('vehicle_bookings')
        .select('id, start_date, end_date, total_price, host_net_amount, status, payment_method, renter_id, vehicles!inner(title, brand, model, owner_id)')
        .in('status', ['confirmed', 'completed']),
      supabase.from('user_roles').select('user_id, role').in('role', ['admin', 'semi_admin'] as any),
      supabase.from('profiles').select('user_id').eq('role', 'admin' as any),
      (supabase as any).from('stats_excluded_users').select('user_id'),
    ]);
    const team = new Set<string>([
      ...(((roles.data as any[]) || []).map((r) => r.user_id)),
      ...(((admins.data as any[]) || []).map((r) => r.user_id)),
      ...(((excluded?.data as any[]) || []).map((r) => r.user_id)),
    ]);

    // Réservations faites par l'équipe (tests) ou sur les annonces de l'équipe : exclues.
    const pb = ((props.data as any[]) || []).filter((b) => !team.has(b.guest_id) && !team.has(b.properties?.host_id));
    const vb = ((vehs.data as any[]) || []).filter((b) => !team.has(b.renter_id) && !team.has(b.vehicles?.owner_id));
    const pIds = pb.map((b) => b.id);
    const vIds = vb.map((b) => b.id);

    const [pPays, vPays, details, dues] = await Promise.all([
      inChunks<any>(pIds, (p) => supabase.from('payments').select('booking_id, amount, status, payment_method').in('booking_id', p).in('status', PAID)),
      inChunks<any>(vIds, (p) => supabase.from('vehicle_payments').select('booking_id, amount, status, payment_method').in('booking_id', p).in('status', PAID)),
      inChunks<any>(
        pb.filter((b) => b.host_net_amount == null).map((b) => b.id),
        (p) => supabase.from('booking_calculation_details').select('booking_id, service_fee, host_commission, host_net_amount, total_price').in('booking_id', p),
      ),
      inChunks<any>([...pIds, ...vIds], (p) =>
        supabase.from('platform_commission_due').select('booking_id, amount_due, status').in('booking_id', p).eq('status', 'paid'),
      ),
    ]);

    const online = new Map<string, number>();
    for (const p of [...pPays, ...vPays]) {
      if (String(p.payment_method || '').toLowerCase() === 'cash') continue;
      online.set(p.booking_id, (online.get(p.booking_id) || 0) + (Number(p.amount) || 0));
    }
    const detailBy = new Map<string, any>(details.map((d) => [d.booking_id, d]));
    const duePaid = new Map<string, number>();
    for (const d of dues) duePaid.set(d.booking_id, (duePaid.get(d.booking_id) || 0) + (Number(d.amount_due) || 0));

    const people = new Map<string, any>();
    const profs = await inChunks<any>(
      [...pb.flatMap((b) => [b.guest_id, b.properties?.host_id]), ...vb.flatMap((b) => [b.renter_id, b.vehicles?.owner_id])],
      (p) => supabase.from('profiles').select('user_id, first_name, last_name, phone, phone_e164').in('user_id', p),
    );
    for (const p of profs) people.set(p.user_id, p);

    const today = new Date().toISOString().slice(0, 10);
    const build = (b: any, k: Kind): Row => {
      const total = Number(b.total_price) || 0;
      let revenue = 0;
      let estimated = false;
      if (b.host_net_amount != null) {
        revenue = total - Number(b.host_net_amount);
      } else if (detailBy.has(b.id)) {
        const d = detailBy.get(b.id);
        revenue =
          d.host_net_amount != null
            ? (Number(d.total_price) || total) - Number(d.host_net_amount)
            : (Number(d.service_fee) || 0) + (Number(d.host_commission) || 0);
      } else {
        revenue = Math.round((total * getCommissionRates(k).totalAkwahomePercent) / 100);
        estimated = true;
      }
      revenue = Math.max(0, Math.round(revenue));
      const paidOnline = online.get(b.id) || 0;
      const collected = Math.min(revenue, paidOnline + (duePaid.get(b.id) || 0));
      const start = k === 'property' ? b.check_in_date : b.start_date;
      const hostId = k === 'property' ? b.properties?.host_id : b.vehicles?.owner_id;
      const host = people.get(hostId);
      const v = b.vehicles || {};
      return {
        kind: k,
        id: b.id,
        title: k === 'property' ? b.properties?.title || 'Logement' : v.title || [v.brand, v.model].filter(Boolean).join(' ') || 'Véhicule',
        start,
        end: k === 'property' ? b.check_out_date : b.end_date,
        status: b.status,
        cash: paidOnline <= 0,
        total,
        revenue,
        estimated,
        collected,
        toCollect: revenue - collected,
        upcoming: !!start && String(start).slice(0, 10) > today,
        guestName: name(people.get(k === 'property' ? b.guest_id : b.renter_id)),
        hostName: name(host),
        hostPhone: host?.phone_e164 || host?.phone || '',
      };
    };

    const all = [...pb.map((b) => build(b, 'property')), ...vb.map((b) => build(b, 'vehicle'))];
    all.sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')));
    setRows(all);
  }, []);

  useEffect(() => {
    load().catch(() => {}).finally(() => setLoading(false));
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load().catch(() => {});
    setRefreshing(false);
  };

  const filtered = useMemo(() => {
    const now = new Date();
    const from = new Date(now);
    if (period === 'month') from.setMonth(now.getMonth() - 1);
    if (period === 'quarter') from.setMonth(now.getMonth() - 3);
    if (period === 'year') from.setFullYear(now.getFullYear() - 1);
    const fromIso = from.toISOString().slice(0, 10);
    return rows.filter((r) => {
      if (kind !== 'all' && r.kind !== kind) return false;
      if (period !== 'all' && (!r.start || String(r.start).slice(0, 10) < fromIso)) return false;
      if (collect === 'to_collect' && !(r.toCollect > 0 && !r.upcoming)) return false;
      if (collect === 'collected' && r.collected <= 0) return false;
      return true;
    });
  }, [rows, kind, period, collect]);

  const totals = useMemo(() => {
    let revenue = 0, collected = 0, toCollect = 0, upcoming = 0, toCollectCount = 0;
    for (const r of filtered) {
      revenue += r.revenue;
      collected += r.collected;
      if (r.toCollect > 0) {
        if (r.upcoming) upcoming += r.toCollect;
        else {
          toCollect += r.toCollect;
          toCollectCount += 1;
        }
      }
    }
    return { revenue, collected, toCollect, upcoming, toCollectCount };
  }, [filtered]);

  const Chip = ({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) => (
    <TouchableOpacity style={[styles.chip, on && styles.chipOn]} onPress={onPress} accessibilityRole="button">
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn} accessibilityLabel="Retour">
        <Ionicons name="arrow-back" size={24} color={INK} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Revenus AkwaHome</Text>
      <View style={styles.iconBtn} />
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <View style={styles.center}>
          <ActivityIndicator size="large" color={GREEN} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {header}
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={styles.hero}>
          <Text style={styles.heroLabel}>Revenus</Text>
          <Text style={styles.heroValue}>{formatPrice(totals.revenue)}</Text>
          <Text style={styles.heroSub}>{filtered.length} séjour(s) confirmés ou terminés, hors annulations et tests</Text>
        </View>
        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Encaissé</Text>
            <Text style={[styles.statValue, { color: GREEN }]}>{formatPrice(totals.collected)}</Text>
          </View>
          <TouchableOpacity style={styles.stat} onPress={() => setCollect(collect === 'to_collect' ? 'all' : 'to_collect')}>
            <Text style={styles.statLabel}>À recevoir des hôtes</Text>
            <Text style={[styles.statValue, { color: '#b45309' }]}>{formatPrice(totals.toCollect)}</Text>
            <Text style={styles.statHint}>{totals.toCollectCount} séjour(s) en espèces</Text>
          </TouchableOpacity>
        </View>
        {totals.upcoming > 0 ? (
          <Text style={styles.note}>
            + {formatPrice(totals.upcoming)} de commission espèces sur des séjours à venir.
          </Text>
        ) : null}

        <View style={styles.chips}>
          <Chip on={kind === 'all'} label="Tout" onPress={() => setKind('all')} />
          <Chip on={kind === 'property'} label="Logements" onPress={() => setKind('property')} />
          <Chip on={kind === 'vehicle'} label="Véhicules" onPress={() => setKind('vehicle')} />
        </View>
        <View style={styles.chips}>
          <Chip on={collect === 'all'} label="Tous" onPress={() => setCollect('all')} />
          <Chip on={collect === 'to_collect'} label="À recevoir" onPress={() => setCollect('to_collect')} />
          <Chip on={collect === 'collected'} label="Encaissés" onPress={() => setCollect('collected')} />
        </View>
        <View style={styles.chips}>
          <Chip on={period === 'all'} label="Depuis le début" onPress={() => setPeriod('all')} />
          <Chip on={period === 'month'} label="30 jours" onPress={() => setPeriod('month')} />
          <Chip on={period === 'quarter'} label="3 mois" onPress={() => setPeriod('quarter')} />
          <Chip on={period === 'year'} label="1 an" onPress={() => setPeriod('year')} />
        </View>

        {filtered.length === 0 ? (
          <Text style={styles.empty}>Aucun séjour pour ces filtres.</Text>
        ) : (
          filtered.map((r) => (
            <TouchableOpacity key={`${r.kind}-${r.id}`} style={styles.card} onPress={() => setSelected(r)} activeOpacity={0.8}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {fmtDate(r.start)} · {r.hostName} · {r.cash ? 'Espèces' : 'En ligne'}
                  </Text>
                </View>
                <Text style={styles.cardAmount}>{formatPrice(r.revenue)}</Text>
              </View>
              {r.toCollect > 0 ? (
                <Text style={[styles.badge, r.upcoming ? styles.badgeSoon : styles.badgeDue]}>
                  {r.upcoming ? `Séjour à venir · ${formatPrice(r.toCollect)} à recevoir` : `${formatPrice(r.toCollect)} à recevoir de l'hôte`}
                </Text>
              ) : (
                <Text style={[styles.badge, styles.badgeOk]}>Encaissé</Text>
              )}
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle} numberOfLines={1}>{selected?.title}</Text>
              <TouchableOpacity onPress={() => setSelected(null)} style={styles.iconBtn} accessibilityLabel="Fermer">
                <Ionicons name="close" size={22} color={MUTED} />
              </TouchableOpacity>
            </View>
            {selected ? (
              <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
                <InfoRow label="Dates" value={`${fmtDate(selected.start)} → ${fmtDate(selected.end)}`} />
                <InfoRow label="Client" value={selected.guestName} />
                <InfoRow label={selected.kind === 'vehicle' ? 'Propriétaire' : 'Hôte'} value={selected.hostName} />
                {selected.hostPhone ? (
                  <TouchableOpacity onPress={() => Linking.openURL(`tel:${selected.hostPhone}`).catch(() => {})}>
                    <InfoRow label="Téléphone" value={selected.hostPhone} link />
                  </TouchableOpacity>
                ) : null}
                <InfoRow label="Paiement" value={selected.cash ? 'Espèces (encaissé par l’hôte)' : 'En ligne'} />
                <InfoRow label="Prix payé par le client" value={formatPrice(selected.total)} />
                <InfoRow label={selected.estimated ? 'Revenu AkwaHome (estimé)' : 'Revenu AkwaHome'} value={formatPrice(selected.revenue)} strong />
                <InfoRow label="Encaissé" value={formatPrice(selected.collected)} />
                <InfoRow label="À recevoir de l’hôte" value={formatPrice(selected.toCollect)} />
                <TouchableOpacity
                  style={styles.primary}
                  onPress={() => {
                    const r = selected;
                    setSelected(null);
                    navigation.navigate('AdminBookingManagement', { bookingId: r.id, bookingType: r.kind });
                  }}
                >
                  <Text style={styles.primaryText}>Voir la réservation</Text>
                </TouchableOpacity>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const InfoRow: React.FC<{ label: string; value: string; strong?: boolean; link?: boolean }> = ({ label, value, strong, link }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Text style={[styles.rowValue, strong && { fontWeight: '800' }, link && { color: GREEN, textDecorationLine: 'underline' }]}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 8, paddingVertical: 6, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0',
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: INK },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 40 },
  hero: { backgroundColor: '#fff', borderRadius: 16, padding: 18, borderWidth: 1, borderColor: '#e2e8f0' },
  heroLabel: { fontSize: 14, color: MUTED, fontWeight: '600' },
  heroValue: { fontSize: 30, fontWeight: '800', color: INK, marginTop: 4 },
  heroSub: { fontSize: 13, color: MUTED, marginTop: 4 },
  statsRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  stat: { flex: 1, backgroundColor: '#fff', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  statLabel: { fontSize: 13, color: MUTED, fontWeight: '600' },
  statValue: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  statHint: { fontSize: 12, color: MUTED, marginTop: 2 },
  note: { fontSize: 13, color: MUTED, marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: INK },
  chipText: { fontSize: 14, color: '#334155', fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  empty: { textAlign: 'center', color: MUTED, marginTop: 40, fontSize: 15 },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginTop: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  cardTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: INK },
  cardMeta: { fontSize: 13, color: MUTED, marginTop: 2 },
  cardAmount: { fontSize: 16, fontWeight: '800', color: INK },
  badge: { alignSelf: 'flex-start', marginTop: 10, fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  badgeOk: { backgroundColor: '#e8f2ea', color: GREEN },
  badgeDue: { backgroundColor: '#fff7ed', color: '#b45309' },
  badgeSoon: { backgroundColor: '#f1f5f9', color: '#475569' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: { maxHeight: '85%', backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sheetTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: INK },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  rowLabel: { fontSize: 14, color: MUTED },
  rowValue: { fontSize: 14, color: INK, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  primary: { marginTop: 18, height: 52, borderRadius: 14, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});

export default AdminRevenueScreen;
