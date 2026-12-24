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
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { useAuth } from '../services/AuthContext';
import { formatAmount } from '../utils/priceCalculator';
import { bookingsPaidOnline, fetchTeamIds, isPayoutOwed, isTeamPayout } from '../lib/payoutOwed';

/**
 * Versements aux hôtes et propriétaires, sur le modèle de Remboursements.
 * N'apparaît que ce qu'AkwaHome doit réellement : argent reçu en ligne (Wave / carte), réservation non annulée,
 * hors comptes de l'équipe. Montant = part de l'hôte (en ligne moins commission) moins pénalités en attente.
 * « Marquer comme payé » marche à tout moment (sans attendre la date prévue) et prévient l'hôte
 * (RPC admin_mark_payout_paid + edge function payout-paid-notify).
 */

type Kind = 'property' | 'vehicle' | 'hotel';
type Tab = 'due' | 'paid';

type PayoutRow = {
  kind: Kind;
  id: string;
  bookingId: string;
  status: Tab;
  code: string | null;
  listing: string;
  startDate: string | null;
  endDate: string | null;
  bookingTotal: number;
  paidOnline: number;
  paymentMethod: string | null;
  cashDue: number;
  commission: number;
  gross: number;
  penalty: number;
  net: number;
  scheduledFor: string | null;
  paidAt: string | null;
  paidBy: string | null;
  paidMethod: string | null;
  paidReference: string | null;
  recipientId: string | null;
  ownerId: string | null;
  guestId: string | null;
  raw: any;
};

type Person = { first_name?: string | null; last_name?: string | null; phone?: string | null; email?: string | null };
type PayInfo = {
  preferred_payment_method?: string | null;
  mobile_money_provider?: string | null;
  mobile_money_number?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  account_holder_name?: string | null;
  iban?: string | null;
};

const GREEN = '#2E7D32';
const INK = '#0f172a';
const MUTED = '#64748b';

const METHODS: { key: string; label: string }[] = [
  { key: 'wave', label: 'Wave' },
  { key: 'orange_money', label: 'Orange Money' },
  { key: 'mtn_money', label: 'MTN MoMo' },
  { key: 'moov_money', label: 'Moov Money' },
  { key: 'bank_transfer', label: 'Virement' },
  { key: 'cash', label: 'Espèces' },
  { key: 'other', label: 'Autre' },
];
const methodLabel = (k: string | null | undefined) => {
  if (!k) return '—';
  const m = METHODS.find((x) => x.key === k);
  if (m) return m.label;
  if (k === 'card' || k === 'stripe') return 'Carte';
  if (k === 'mobile_money') return 'Mobile Money';
  return k;
};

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

const personName = (p?: Person | null, fallback = 'Hôte') =>
  [p?.first_name, p?.last_name].filter(Boolean).join(' ').trim() || fallback;

const kindLabel = (k: Kind) => (k === 'vehicle' ? 'Véhicule' : k === 'hotel' ? 'Hôtel' : 'Logement');

/** Où verser : moyen renseigné par l'hôte dans ses infos de paiement. */
const payInfoText = (i?: PayInfo | null): string | null => {
  if (!i) return null;
  if (i.mobile_money_number) {
    const provider = methodLabel(i.mobile_money_provider === 'orange' ? 'orange_money' : i.mobile_money_provider === 'mtn' ? 'mtn_money' : i.mobile_money_provider === 'moov' ? 'moov_money' : i.mobile_money_provider || 'mobile_money');
    if (i.preferred_payment_method !== 'bank_transfer' || !i.account_number) return `${provider} · ${i.mobile_money_number}`;
  }
  if (i.account_number || i.iban) {
    return [i.bank_name, i.iban || i.account_number, i.account_holder_name].filter(Boolean).join(' · ');
  }
  return null;
};

const defaultMethod = (i?: PayInfo | null) => {
  if (!i) return 'wave';
  if (i.preferred_payment_method === 'bank_transfer') return 'bank_transfer';
  const p = String(i.mobile_money_provider || '').toLowerCase();
  if (p.includes('orange')) return 'orange_money';
  if (p.includes('mtn')) return 'mtn_money';
  if (p.includes('moov')) return 'moov_money';
  return 'wave';
};

const AdminPayoutsScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user } = useAuth();
  const [rows, setRows] = useState<PayoutRow[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [payInfo, setPayInfo] = useState<Record<string, PayInfo>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('due');
  const [selected, setSelected] = useState<PayoutRow | null>(null);
  const [method, setMethod] = useState('wave');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [sendingInvoice, setSendingInvoice] = useState(false);

  const load = useCallback(async () => {
    const db = supabase as any;
    const payoutCols =
      'id, booking_id, total_amount, commission_amount, commission_rate, admin_payment_status, admin_paid_at, admin_paid_by, admin_payment_method, admin_payment_reference, admin_paid_amount, scheduled_for';
    const [hp, vp, hotel, team] = await Promise.all([
      db
        .from('host_payouts')
        .select(
          `${payoutCols}, host_id, beneficiary_user_id, host_amount, booking:bookings(id, booking_code, check_in_date, check_out_date, total_price, status, payment_method, cash_due_amount, guest_id, properties(title, host_id))`,
        )
        .order('scheduled_for', { ascending: false }),
      db
        .from('vehicle_payouts')
        .select(
          `${payoutCols}, owner_id, owner_amount, booking:vehicle_bookings(id, vehicle_booking_code, start_date, end_date, total_price, status, payment_method, cash_due_amount, renter_id, vehicles(title, brand, model, owner_id))`,
        )
        .order('scheduled_for', { ascending: false }),
      db
        .from('hotel_payouts')
        .select(
          `${payoutCols}, host_id, host_amount, booking:hotel_bookings(id, check_in_date, check_out_date, total_price, status, payment_method, cash_due_amount, guest_id, establishment:hotel_establishments(title, host_id))`,
        )
        .order('scheduled_for', { ascending: false }),
      fetchTeamIds(),
    ]);

    const hpList = ((hp.data as any[]) || []).filter((p) => p.booking);
    const vpList = ((vp.data as any[]) || []).filter((p) => p.booking);
    const hotelList = ((hotel.data as any[]) || []).filter((p) => p.booking);

    const [propPaid, vehPaid, penRes] = await Promise.all([
      bookingsPaidOnline('property', hpList.map((p) => p.booking_id)),
      bookingsPaidOnline('vehicle', vpList.map((p) => p.booking_id)),
      db.from('penalty_tracking').select('host_id, booking_id, vehicle_booking_id, penalty_amount').eq('status', 'pending'),
    ]);
    const penalties = (penRes.data as any[]) || [];
    const penaltyFor = (hostId: string, bookingId: string, vehicle: boolean) =>
      penalties
        .filter((x) => x.host_id === hostId && (vehicle ? x.vehicle_booking_id === bookingId : x.booking_id === bookingId && !x.vehicle_booking_id))
        .reduce((s, x) => s + (Number(x.penalty_amount) || 0), 0);

    const out: PayoutRow[] = [];
    const base = (p: any, gross: number, penalty: number) => {
      const status: Tab = p.admin_payment_status === 'paid' ? 'paid' : 'due';
      const net = status === 'paid' && p.admin_paid_amount != null ? Number(p.admin_paid_amount) : Math.max(0, gross - penalty);
      return {
        id: p.id,
        bookingId: p.booking_id,
        status,
        bookingTotal: Number(p.booking.total_price) || 0,
        paidOnline: Number(p.total_amount) || 0,
        paymentMethod: p.booking.payment_method || null,
        cashDue: Number(p.booking.cash_due_amount) || 0,
        commission: Number(p.commission_amount) || 0,
        gross,
        penalty: status === 'paid' ? 0 : penalty,
        net,
        scheduledFor: p.scheduled_for,
        paidAt: p.admin_paid_at,
        paidBy: p.admin_paid_by,
        paidMethod: p.admin_payment_method || null,
        paidReference: p.admin_payment_reference || null,
        raw: p,
      };
    };

    for (const p of hpList) {
      if (isTeamPayout(p, team)) continue;
      if (!isPayoutOwed(p.admin_payment_status, p.booking.status, propPaid.has(p.booking_id))) continue;
      const gross = Number(p.host_amount) || 0;
      out.push({
        ...base(p, gross, penaltyFor(p.host_id, p.booking_id, false)),
        kind: 'property',
        code: p.booking.booking_code || null,
        listing: p.booking.properties?.title || 'Logement',
        startDate: p.booking.check_in_date,
        endDate: p.booking.check_out_date,
        recipientId: p.beneficiary_user_id || p.host_id,
        ownerId: p.beneficiary_user_id ? p.host_id : null,
        guestId: p.booking.guest_id,
      });
    }
    for (const p of vpList) {
      if (isTeamPayout(p, team)) continue;
      if (!isPayoutOwed(p.admin_payment_status, p.booking.status, vehPaid.has(p.booking_id))) continue;
      const v = p.booking.vehicles || {};
      const gross = Number(p.owner_amount) || 0;
      out.push({
        ...base(p, gross, penaltyFor(p.owner_id, p.booking_id, true)),
        kind: 'vehicle',
        code: p.booking.vehicle_booking_code || null,
        listing: v.title || [v.brand, v.model].filter(Boolean).join(' ') || 'Véhicule',
        startDate: p.booking.start_date,
        endDate: p.booking.end_date,
        recipientId: p.owner_id,
        ownerId: null,
        guestId: p.booking.renter_id,
      });
    }
    for (const p of hotelList) {
      const hostId = p.host_id || p.booking.establishment?.host_id;
      if (isTeamPayout({ ...p, host_id: hostId }, team)) continue;
      if (p.admin_payment_status !== 'paid' && p.booking.status === 'cancelled') continue;
      out.push({
        ...base(p, Number(p.host_amount) || 0, 0),
        kind: 'hotel',
        code: null,
        listing: p.booking.establishment?.title || 'Hôtel',
        startDate: p.booking.check_in_date,
        endDate: p.booking.check_out_date,
        recipientId: hostId,
        ownerId: null,
        guestId: p.booking.guest_id,
      });
    }

    const ids = Array.from(
      new Set(out.flatMap((r) => [r.recipientId, r.ownerId, r.guestId, r.paidBy]).filter(Boolean)),
    ) as string[];
    const recipients = Array.from(new Set(out.map((r) => r.recipientId).filter(Boolean))) as string[];
    const map: Record<string, Person> = {};
    const info: Record<string, PayInfo> = {};
    if (ids.length) {
      const [profs, pay] = await Promise.all([
        db.from('profiles').select('user_id, first_name, last_name, phone, email').in('user_id', ids),
        recipients.length
          ? db
              .from('host_payment_info')
              .select('user_id, preferred_payment_method, mobile_money_provider, mobile_money_number, bank_name, account_number, account_holder_name, iban')
              .in('user_id', recipients)
          : Promise.resolve({ data: [] }),
      ]);
      for (const p of (profs.data as any[]) || []) map[p.user_id] = p;
      for (const p of (pay.data as any[]) || []) info[p.user_id] = p;
    }
    setPeople(map);
    setPayInfo(info);
    setRows(out);
  }, []);

  useEffect(() => {
    load()
      .catch(() => Alert.alert('Erreur', 'Impossible de charger les versements.'))
      .finally(() => setLoading(false));
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load().catch(() => {});
    setRefreshing(false);
  };

  const due = useMemo(
    () =>
      rows
        .filter((r) => r.status === 'due')
        .sort((a, b) => new Date(a.scheduledFor || 0).getTime() - new Date(b.scheduledFor || 0).getTime()),
    [rows],
  );
  const done = useMemo(
    () =>
      rows
        .filter((r) => r.status === 'paid')
        .sort((a, b) => new Date(b.paidAt || 0).getTime() - new Date(a.paidAt || 0).getTime()),
    [rows],
  );
  const list = tab === 'due' ? due : done;
  const dueTotal = due.reduce((s, r) => s + r.net, 0);

  const openRow = (r: PayoutRow) => {
    setSelected(r);
    setMethod(defaultMethod(payInfo[r.recipientId || '']));
    setReference('');
  };

  const markPaid = () => {
    const sel = selected;
    if (!sel) return;
    const host = personName(people[sel.recipientId || '']);
    Alert.alert(
      'Confirmer le versement',
      `${formatAmount(sel.net)} envoyés à ${host} par ${methodLabel(method)} ?\n\n${host} sera prévenu par notification et e-mail.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Confirmer',
          onPress: async () => {
            setSaving(true);
            const { error } = await (supabase as any).rpc('admin_mark_payout_paid', {
              p_kind: sel.kind,
              p_payout_id: sel.id,
              p_method: method,
              p_reference: reference.trim() || null,
            });
            setSaving(false);
            if (error) {
              const msg = String(error.message || '');
              Alert.alert(
                'Erreur',
                msg.includes('already_paid')
                  ? 'Ce versement a déjà été noté comme payé.'
                  : msg.includes('booking_cancelled')
                    ? 'La réservation a été annulée : rien à verser.'
                    : "Le versement n'a pas pu être enregistré.",
              );
              await load().catch(() => {});
              return;
            }
            setSelected(null);
            await load().catch(() => {});
          },
        },
      ],
    );
  };

  const sendInvoice = async () => {
    const sel = selected;
    if (!sel || !user) return;
    setSendingInvoice(true);
    try {
      const { error } = await supabase.functions.invoke('send-email', {
        body: {
          type: 'akwahome_revenue_invoice',
          to: user.email || 'admin@akwahome.com',
          data: {
            payoutId: sel.id,
            bookingId: sel.bookingId,
            serviceType: sel.kind,
            title: sel.listing,
            dates: `${fmtDate(sel.startDate)} - ${fmtDate(sel.endDate)}`,
            recipientName: personName(people[sel.recipientId || '']),
            totalAmount: sel.paidOnline,
            commissionAmount: sel.commission,
            commissionRate: sel.raw?.commission_rate || 0,
            hostAmount: sel.gross,
            scheduledFor: sel.scheduledFor,
            paidAt: sel.paidAt,
            paymentStatus: sel.status === 'paid' ? 'paid' : 'pending',
          },
        },
      });
      if (error) throw error;
      Alert.alert('Envoyée', `La facture AkwaHome a été envoyée à ${user.email || 'admin@akwahome.com'}.`);
    } catch {
      Alert.alert('Erreur', "La facture n'a pas pu être envoyée.");
    } finally {
      setSendingInvoice(false);
    }
  };

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} accessibilityLabel="Retour">
        <Ionicons name="arrow-back" size={24} color={INK} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Versements hôtes</Text>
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
  const selHost = sel ? people[sel.recipientId || ''] : null;
  const selPhone = selHost?.phone || '';
  const selWhere = sel ? payInfoText(payInfo[sel.recipientId || '']) : null;
  const now = Date.now();

  return (
    <SafeAreaView style={styles.container}>
      {header}
      <View style={styles.tabs}>
        {(['due', 'paid'] as Tab[]).map((k) => (
          <TouchableOpacity
            key={k}
            style={[styles.tab, tab === k && styles.tabActive]}
            onPress={() => setTab(k)}
            accessibilityRole="button"
          >
            <Text style={[styles.tabText, tab === k && styles.tabTextActive]}>
              {k === 'due' ? `À verser (${due.length})` : `Versés (${done.length})`}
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
            {formatAmount(dueTotal)} à verser au total. Seul l'argent reçu en ligne (Wave, carte) est listé, commission
            AkwaHome déjà retirée.
          </Text>
        ) : null}

        {list.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="checkmark-circle-outline" size={48} color="#cbd5e1" />
            <Text style={styles.emptyText}>{tab === 'due' ? 'Aucun versement à faire.' : 'Aucun versement noté pour le moment.'}</Text>
          </View>
        ) : (
          list.map((r) => {
            const h = people[r.recipientId || ''];
            const early = r.status === 'due' && r.scheduledFor && new Date(r.scheduledFor).getTime() > now;
            return (
              <TouchableOpacity key={`${r.kind}-${r.id}`} style={styles.card} onPress={() => openRow(r)} activeOpacity={0.8}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.cardName} numberOfLines={1}>{personName(h)}</Text>
                    <Text style={styles.cardListing} numberOfLines={1}>
                      {r.kind !== 'property' ? `${kindLabel(r.kind)} · ` : ''}{r.listing}
                    </Text>
                  </View>
                  <Text style={[styles.cardAmount, r.status === 'paid' && { color: GREEN }]}>{formatAmount(r.net)}</Text>
                </View>
                <Text style={styles.cardMeta} numberOfLines={2}>
                  {r.status === 'due'
                    ? `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)} · ${early ? `prévu le ${fmtDate(r.scheduledFor)}` : 'à verser maintenant'}`
                    : `Versé le ${fmtDate(r.paidAt)}${r.paidMethod ? ` par ${methodLabel(r.paidMethod)}` : ''}`}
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
              <Text style={styles.sheetTitle}>{sel?.status === 'due' ? 'À verser' : 'Versé'}</Text>
              <TouchableOpacity onPress={() => setSelected(null)} style={styles.close} accessibilityLabel="Fermer">
                <Ionicons name="close" size={22} color={MUTED} />
              </TouchableOpacity>
            </View>
            {sel ? (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
                <Text style={styles.bigAmount}>{formatAmount(sel.net)}</Text>
                <View style={styles.box}>
                  <Row label={sel.kind === 'vehicle' ? 'Propriétaire' : 'Hôte'} value={personName(selHost)} />
                  {sel.ownerId ? <Row label="Pour le compte de" value={personName(people[sel.ownerId])} /> : null}
                  {selPhone ? (
                    <TouchableOpacity onPress={() => Linking.openURL(`tel:${selPhone}`).catch(() => {})}>
                      <Row label="Téléphone" value={selPhone} link />
                    </TouchableOpacity>
                  ) : null}
                  <Row label="Où verser" value={selWhere || 'Non renseigné'} />
                  <Row label={kindLabel(sel.kind)} value={sel.listing} />
                  {sel.code ? <Row label="Réservation" value={sel.code} /> : null}
                  <Row label="Dates" value={`${fmtDate(sel.startDate)} → ${fmtDate(sel.endDate)}`} />
                  <Row label={sel.kind === 'vehicle' ? 'Locataire' : 'Voyageur'} value={personName(people[sel.guestId || ''], '—')} />
                </View>

                <Text style={styles.label}>Le détail</Text>
                <View style={styles.box}>
                  <Row label="Total de la réservation" value={formatAmount(sel.bookingTotal)} />
                  <Row label="Reçu en ligne" value={`${formatAmount(sel.paidOnline)} · ${methodLabel(sel.paymentMethod)}`} />
                  <Row label="Commission AkwaHome" value={`− ${formatAmount(sel.commission)}`} />
                  {sel.penalty > 0 ? <Row label="Pénalité en attente" value={`− ${formatAmount(sel.penalty)}`} /> : null}
                  <View style={styles.divider} />
                  <Row label={sel.status === 'due' ? 'À verser' : 'Versé'} value={formatAmount(sel.net)} strong />
                  {sel.cashDue > 0 ? (
                    <Text style={styles.boxNote}>
                      Le reste, {formatAmount(sel.cashDue)}, est payé en espèces directement à l'hôte à l'arrivée.
                    </Text>
                  ) : null}
                </View>

                {sel.status === 'due' ? (
                  <>
                    {sel.scheduledFor && new Date(sel.scheduledFor).getTime() > now ? (
                      <Text style={styles.hint}>Prévu le {fmtDate(sel.scheduledFor)} : vous pouvez le verser dès maintenant.</Text>
                    ) : null}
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
                    <Text style={styles.label}>Référence (facultatif)</Text>
                    <TextInput
                      style={styles.input}
                      value={reference}
                      onChangeText={setReference}
                      placeholder="Ex. référence de la transaction Wave"
                      placeholderTextColor="#94a3b8"
                    />
                    <TouchableOpacity
                      style={[styles.primary, saving && { opacity: 0.6 }]}
                      onPress={markPaid}
                      disabled={saving}
                      accessibilityRole="button"
                    >
                      {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Marquer comme payé</Text>}
                    </TouchableOpacity>
                    <Text style={styles.hint}>
                      Envoyez d'abord l'argent, puis notez-le ici. L'hôte est prévenu aussitôt par notification et e-mail.
                    </Text>
                  </>
                ) : (
                  <View style={styles.box}>
                    <Row label="Versé le" value={fmtDate(sel.paidAt, true)} />
                    <Row label="Par" value={methodLabel(sel.paidMethod)} />
                    {sel.paidReference ? <Row label="Référence" value={sel.paidReference} /> : null}
                    <Row label="Noté par" value={personName(people[sel.paidBy || ''], '—')} />
                  </View>
                )}

                <TouchableOpacity onPress={sendInvoice} disabled={sendingInvoice} style={styles.linkBtn} accessibilityRole="button">
                  <Text style={styles.linkText}>{sendingInvoice ? 'Envoi…' : 'Recevoir la facture AkwaHome par e-mail'}</Text>
                </TouchableOpacity>
              </ScrollView>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
};

const Row: React.FC<{ label: string; value: string; link?: boolean; strong?: boolean }> = ({ label, value, link, strong }) => (
  <View style={styles.row}>
    <Text style={[styles.rowLabel, strong && { color: INK, fontWeight: '700' }]}>{label}</Text>
    <Text
      style={[
        styles.rowValue,
        link && { color: GREEN, textDecorationLine: 'underline' },
        strong && { fontSize: 16, fontWeight: '800' },
      ]}
    >
      {value}
    </Text>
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
  sheet: { maxHeight: '92%', backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: INK },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  bigAmount: { fontSize: 30, fontWeight: '800', color: INK, marginTop: 4, marginBottom: 12 },
  box: { backgroundColor: '#f8fafc', borderRadius: 12, padding: 12, marginBottom: 8 },
  boxNote: { fontSize: 13, color: MUTED, marginTop: 8, lineHeight: 18 },
  divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 6 },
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
  linkBtn: { marginTop: 16, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: MUTED, fontSize: 14, textDecorationLine: 'underline' },
});

export default AdminPayoutsScreen;
