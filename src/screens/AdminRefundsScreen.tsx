import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { formatAmount } from '../utils/priceCalculator';
import type { RootStackParamList } from '../types';

/**
 * Remboursements : réservations annulées dont une somme a été payée en ligne (Wave / carte).
 * Le statut vient de la base (refund_status, rempli à l'annulation) :
 * « due » = à rembourser, « refunded » = remboursé (noté ici par un admin).
 * Les réservations en espèces sans paiement en ligne n'apparaissent jamais.
 */

type Kind = 'property' | 'vehicle';
type Tab = 'due' | 'refunded';

type RefundRow = {
  kind: Kind;
  id: string;
  code: string | null;
  listing: string;
  startDate: string | null;
  endDate: string | null;
  totalPrice: number;
  paymentMethod: string | null;
  cancelledAt: string | null;
  reason: string | null;
  penalty: number;
  status: Tab;
  paidOnline: number;
  amount: number;
  refundedAt: string | null;
  refundMethod: string | null;
  refundNote: string | null;
  refundedBy: string | null;
  guestId: string | null;
};

type Person = { first_name?: string | null; last_name?: string | null; phone?: string | null; phone_e164?: string | null; email?: string | null };

const GREEN = '#2E7D32';
const INK = '#0f172a';
const MUTED = '#64748b';

const METHODS: { key: string; label: string }[] = [
  { key: 'wave', label: 'Wave' },
  { key: 'orange_money', label: 'Orange Money' },
  { key: 'mtn_money', label: 'MTN MoMo' },
  { key: 'moov_money', label: 'Moov Money' },
  { key: 'card', label: 'Carte' },
  { key: 'other', label: 'Autre' },
];
const methodLabel = (k: string | null | undefined) =>
  METHODS.find((m) => m.key === k)?.label || (k === 'cash' ? 'Espèces' : k || '—');

const fmtDate = (d: string | null | undefined, withTime = false) => {
  if (!d) return '—';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
};

const personName = (p?: Person | null) =>
  [p?.first_name, p?.last_name].filter(Boolean).join(' ').trim() || 'Voyageur';

const AdminRefundsScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'AdminRefunds'>>();
  const openId = route.params?.bookingId;

  const [rows, setRows] = useState<RefundRow[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('due');
  const [selected, setSelected] = useState<RefundRow | null>(null);
  const [amountText, setAmountText] = useState('');
  const [method, setMethod] = useState('wave');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const common =
      'id, total_price, payment_method, cancelled_at, cancellation_reason, cancellation_penalty, refund_status, refund_paid_online, refund_amount, refunded_at, refund_method, refund_note, refunded_by';
    const [props, vehs] = await Promise.all([
      supabase
        .from('bookings')
        .select(`${common}, booking_code, check_in_date, check_out_date, guest_id, properties(title)`)
        .eq('status', 'cancelled')
        .in('refund_status', ['due', 'refunded'])
        .order('cancelled_at', { ascending: false }),
      supabase
        .from('vehicle_bookings')
        .select(`${common}, vehicle_booking_code, start_date, end_date, renter_id, vehicles(title, brand, model)`)
        .eq('status', 'cancelled')
        .in('refund_status', ['due', 'refunded'])
        .order('cancelled_at', { ascending: false }),
    ]);
    const out: RefundRow[] = [];
    const base = (b: any) => ({
      id: b.id,
      totalPrice: Number(b.total_price) || 0,
      paymentMethod: b.payment_method,
      cancelledAt: b.cancelled_at,
      reason: b.cancellation_reason,
      penalty: Number(b.cancellation_penalty) || 0,
      status: b.refund_status as Tab,
      paidOnline: Number(b.refund_paid_online) || 0,
      amount: Number(b.refund_amount) || 0,
      refundedAt: b.refunded_at,
      refundMethod: b.refund_method,
      refundNote: b.refund_note,
      refundedBy: b.refunded_by,
    });
    for (const b of (props.data as any[]) || []) {
      out.push({
        ...base(b),
        kind: 'property',
        code: b.booking_code,
        listing: b.properties?.title || 'Logement',
        startDate: b.check_in_date,
        endDate: b.check_out_date,
        guestId: b.guest_id,
      });
    }
    for (const b of (vehs.data as any[]) || []) {
      const v = b.vehicles || {};
      out.push({
        ...base(b),
        kind: 'vehicle',
        code: b.vehicle_booking_code,
        listing: v.title || [v.brand, v.model].filter(Boolean).join(' ') || 'Véhicule',
        startDate: b.start_date,
        endDate: b.end_date,
        guestId: b.renter_id,
      });
    }
    out.sort((a, b) => new Date(b.cancelledAt || 0).getTime() - new Date(a.cancelledAt || 0).getTime());

    const ids = Array.from(new Set(out.flatMap((r) => [r.guestId, r.refundedBy]).filter(Boolean))) as string[];
    const map: Record<string, Person> = {};
    if (ids.length) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('user_id, first_name, last_name, phone, phone_e164, email')
        .in('user_id', ids);
      for (const p of (profs as any[]) || []) map[p.user_id] = p;
    }
    setPeople(map);
    setRows(out);
    return out;
  }, []);

  const openRow = useCallback((r: RefundRow) => {
    setSelected(r);
    setAmountText(String(r.amount || ''));
    setMethod(r.paymentMethod === 'card' ? 'card' : 'wave');
    setNote('');
  }, []);

  useEffect(() => {
    let alive = true;
    load()
      .then((out) => {
        if (!alive || !openId) return;
        const hit = out.find((r) => r.id === openId);
        if (hit) {
          setTab(hit.status);
          openRow(hit);
        }
      })
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [load, openId, openRow]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load().catch(() => {});
    setRefreshing(false);
  };

  const due = useMemo(() => rows.filter((r) => r.status === 'due'), [rows]);
  const done = useMemo(() => rows.filter((r) => r.status === 'refunded'), [rows]);
  const list = tab === 'due' ? due : done;
  const dueTotal = due.reduce((s, r) => s + r.amount, 0);

  const markRefunded = () => {
    if (!selected) return;
    const amount = Math.round(Number(amountText.replace(/[^\d]/g, '')));
    if (!amount || amount <= 0) {
      Alert.alert('Montant manquant', 'Indiquez le montant réellement envoyé.');
      return;
    }
    if (amount > selected.paidOnline) {
      Alert.alert('Montant trop élevé', `Le voyageur a payé ${formatAmount(selected.paidOnline)} en ligne.`);
      return;
    }
    const guest = personName(people[selected.guestId || '']);
    Alert.alert(
      'Confirmer le remboursement',
      `${formatAmount(amount)} envoyés à ${guest} par ${methodLabel(method)} ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Confirmer',
          onPress: async () => {
            setSaving(true);
            const { error } = await (supabase as any).rpc('admin_mark_refund', {
              p_kind: selected.kind,
              p_booking_id: selected.id,
              p_amount: amount,
              p_method: method,
              p_note: note.trim() || null,
            });
            setSaving(false);
            if (error) {
              Alert.alert('Erreur', String(error.message || '').includes('not_due')
                ? 'Ce remboursement a déjà été noté.'
                : "Le remboursement n'a pas pu être enregistré.");
              return;
            }
            setSelected(null);
            await load().catch(() => {});
          },
        },
      ],
    );
  };

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityLabel="Retour">
        <Ionicons name="arrow-back" size={24} color={INK} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Remboursements</Text>
      <View style={{ width: 44 }} />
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

  const sel = selected;
  const selGuest = sel ? people[sel.guestId || ''] : null;
  const selPhone = selGuest?.phone_e164 || selGuest?.phone || '';

  return (
    <SafeAreaView style={styles.container}>
      {header}
      <View style={styles.tabs}>
        {(['due', 'refunded'] as Tab[]).map((k) => (
          <TouchableOpacity
            key={k}
            style={[styles.tab, tab === k && styles.tabActive]}
            onPress={() => setTab(k)}
            accessibilityRole="button"
          >
            <Text style={[styles.tabText, tab === k && styles.tabTextActive]}>
              {k === 'due' ? `À rembourser (${due.length})` : `Remboursés (${done.length})`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {tab === 'due' && due.length > 0 ? (
          <Text style={styles.summary}>
            {formatAmount(dueTotal)} à rembourser au total. Seules les sommes payées en ligne (Wave, carte) sont
            listées.
          </Text>
        ) : null}

        {list.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="checkmark-circle-outline" size={48} color="#cbd5e1" />
            <Text style={styles.emptyText}>
              {tab === 'due' ? 'Aucun remboursement à faire.' : 'Aucun remboursement noté pour le moment.'}
            </Text>
          </View>
        ) : (
          list.map((r) => {
            const g = people[r.guestId || ''];
            return (
              <TouchableOpacity key={`${r.kind}-${r.id}`} style={styles.card} onPress={() => openRow(r)} activeOpacity={0.8}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.cardName} numberOfLines={1}>{personName(g)}</Text>
                    <Text style={styles.cardListing} numberOfLines={1}>
                      {r.kind === 'vehicle' ? 'Véhicule · ' : ''}{r.listing}
                    </Text>
                  </View>
                  <Text style={[styles.cardAmount, r.status === 'refunded' && { color: GREEN }]}>{formatAmount(r.amount)}</Text>
                </View>
                <Text style={styles.cardMeta} numberOfLines={2}>
                  {r.status === 'due'
                    ? `${r.reason || 'Annulée'} · ${fmtDate(r.cancelledAt)}`
                    : `Remboursé le ${fmtDate(r.refundedAt)} par ${methodLabel(r.refundMethod)}`}
                </Text>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <Modal visible={!!sel} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>{sel?.status === 'due' ? 'À rembourser' : 'Remboursé'}</Text>
              <TouchableOpacity onPress={() => setSelected(null)} style={styles.close} accessibilityLabel="Fermer">
                <Ionicons name="close" size={22} color={MUTED} />
              </TouchableOpacity>
            </View>
            {sel ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
                <Text style={styles.bigAmount}>{formatAmount(sel.amount)}</Text>
                <View style={styles.box}>
                  <Row label="Voyageur" value={personName(selGuest)} />
                  {selPhone ? (
                    <TouchableOpacity onPress={() => Linking.openURL(`tel:${selPhone}`).catch(() => {})}>
                      <Row label="Téléphone" value={selPhone} link />
                    </TouchableOpacity>
                  ) : null}
                  <Row label={sel.kind === 'vehicle' ? 'Véhicule' : 'Logement'} value={sel.listing} />
                  {sel.code ? <Row label="Réservation" value={sel.code} /> : null}
                  <Row label="Dates" value={`${fmtDate(sel.startDate)} → ${fmtDate(sel.endDate)}`} />
                  <Row label="Annulée" value={`${fmtDate(sel.cancelledAt, true)}`} />
                  <Row label="Motif" value={sel.reason || '—'} />
                  <Row label="Payé en ligne" value={`${formatAmount(sel.paidOnline)} · ${methodLabel(sel.paymentMethod)}`} />
                  {sel.penalty > 0 && sel.amount < sel.paidOnline ? (
                    <Row label="Pénalité retenue" value={formatAmount(sel.paidOnline - sel.amount)} />
                  ) : null}
                </View>

                {sel.status === 'due' ? (
                  <>
                    <Text style={styles.label}>Montant envoyé</Text>
                    <TextInput
                      style={styles.input}
                      value={amountText}
                      onChangeText={setAmountText}
                      keyboardType="number-pad"
                      accessibilityLabel="Montant envoyé"
                    />
                    <Text style={styles.label}>Envoyé par</Text>
                    <View style={styles.chips}>
                      {METHODS.map((m) => (
                        <TouchableOpacity
                          key={m.key}
                          style={[styles.chip, method === m.key && styles.chipActive]}
                          onPress={() => setMethod(m.key)}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.chipText, method === m.key && styles.chipTextActive]}>{m.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.label}>Note (facultatif)</Text>
                    <TextInput
                      style={[styles.input, { height: 72, paddingTop: 12, textAlignVertical: 'top' }]}
                      value={note}
                      onChangeText={setNote}
                      multiline
                      placeholder="Ex. référence de la transaction Wave"
                      placeholderTextColor="#94a3b8"
                    />
                    <TouchableOpacity
                      style={[styles.primary, saving && { opacity: 0.6 }]}
                      onPress={markRefunded}
                      disabled={saving}
                      accessibilityRole="button"
                    >
                      {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Marquer comme remboursé</Text>}
                    </TouchableOpacity>
                    <Text style={styles.hint}>
                      Envoyez d'abord l'argent au voyageur, puis notez-le ici. Pendant la phase de test, le voyageur
                      n'est pas prévenu automatiquement : prévenez-le vous-même.
                    </Text>
                  </>
                ) : (
                  <View style={styles.box}>
                    <Row label="Remboursé le" value={fmtDate(sel.refundedAt, true)} />
                    <Row label="Par" value={methodLabel(sel.refundMethod)} />
                    <Row label="Noté par" value={personName(people[sel.refundedBy || ''])} />
                    {sel.refundNote ? <Row label="Note" value={sel.refundNote} /> : null}
                  </View>
                )}
              </ScrollView>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

const Row: React.FC<{ label: string; value: string; link?: boolean }> = ({ label, value, link }) => (
  <View style={styles.row}>
    <Text style={styles.rowLabel}>{label}</Text>
    <Text style={[styles.rowValue, link && { color: GREEN, textDecorationLine: 'underline' }]}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: INK },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', gap: 8, padding: 12, backgroundColor: '#fff' },
  tab: { flex: 1, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f5f9' },
  tabActive: { backgroundColor: INK },
  tabText: { fontSize: 14, fontWeight: '600', color: '#334155' },
  tabTextActive: { color: '#fff' },
  content: { padding: 16, paddingBottom: 40 },
  summary: { fontSize: 14, color: '#475569', marginBottom: 12, lineHeight: 20 },
  empty: { alignItems: 'center', paddingVertical: 60, gap: 10 },
  emptyText: { fontSize: 15, color: MUTED },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  cardName: { fontSize: 16, fontWeight: '700', color: INK },
  cardListing: { fontSize: 14, color: '#475569', marginTop: 2 },
  cardAmount: { fontSize: 17, fontWeight: '800', color: '#b45309' },
  cardMeta: { fontSize: 13, color: MUTED, marginTop: 8 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: { maxHeight: '90%', backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: INK },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  bigAmount: { fontSize: 30, fontWeight: '800', color: INK, marginTop: 4, marginBottom: 12 },
  box: { backgroundColor: '#f8fafc', borderRadius: 12, padding: 12, marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6 },
  rowLabel: { fontSize: 14, color: MUTED },
  rowValue: { fontSize: 14, color: INK, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  label: { fontSize: 14, fontWeight: '600', color: INK, marginTop: 14, marginBottom: 8 },
  input: { height: 50, borderWidth: 1.5, borderColor: '#d6dbe0', borderRadius: 12, paddingHorizontal: 14, fontSize: 16, color: INK },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 38, borderRadius: 19, borderWidth: 1.5, borderColor: '#d6dbe0', alignItems: 'center', justifyContent: 'center' },
  chipActive: { borderColor: GREEN, backgroundColor: '#e8f2ea' },
  chipText: { fontSize: 14, color: '#334155', fontWeight: '600' },
  chipTextActive: { color: GREEN },
  primary: { marginTop: 20, height: 54, borderRadius: 14, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  hint: { marginTop: 10, fontSize: 13, lineHeight: 19, color: MUTED },
});

export default AdminRefundsScreen;
