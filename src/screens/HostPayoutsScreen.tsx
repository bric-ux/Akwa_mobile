import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  SafeAreaView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../services/AuthContext';
import { supabase } from '../services/supabase';
import { bookingsPaidOnline, isPayoutOwed } from '../lib/payoutOwed';
import { useCurrency } from '../hooks/useCurrency';
import { HOST_COLORS } from '../constants/colors';
import { TAB_BAR_SPACE_STYLE } from '../navigation/floatingTabBar';
import { onTabScroll } from '../navigation/tabBarScroll';

interface PayoutRow {
  id: string;
  host_amount: number;
  payout_details?: {
    original_host_amount?: number;
    penalties_deducted?: number;
    penalty_retention_label?: string;
    final_host_amount?: number;
  } | null;
  admin_payment_status: string | null;
  admin_paid_at: string | null;
  scheduled_for: string;
  booking: {
    check_in_date: string;
    check_out_date: string;
    properties: { title: string } | null;
  } | null;
  payment: { status: string; paid_at: string | null } | null;
  /** Co-hôtes : « to_cohost » = versement destiné au co-hôte ; « as_cohost » = je suis le co-hôte payé. */
  cohostRole?: 'to_cohost' | 'as_cohost' | null;
  /** Logement transféré depuis : je ne lis plus la réservation, mais ce versement m'est dû. */
  transferred?: boolean;
}

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const HostPayoutsScreen: React.FC = () => {
  const { user } = useAuth();
  const { formatPrice } = useCurrency();
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadPayouts = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      // Requête minimale d'abord pour vérifier que host_payouts est bien lu (RLS)
      const { data: rawData, error: rawError } = await supabase
        .from('host_payouts')
        .select('id, host_id, beneficiary_user_id, host_amount, payout_details, admin_payment_status, admin_paid_at, scheduled_for, booking_id, payment_id')
        .or(`host_id.eq.${user.id},beneficiary_user_id.eq.${user.id}`)
        .order('scheduled_for', { ascending: false });

      if (rawError) {
        console.error('[HostPayouts] Erreur host_payouts:', rawError.message, rawError.code);
        setPayouts([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const rows = (rawData ?? []) as unknown as Array<{
        id: string;
        host_id: string;
        beneficiary_user_id: string | null;
        host_amount: number;
        payout_details?: PayoutRow['payout_details'];
        admin_payment_status: string | null;
        admin_paid_at: string | null;
        scheduled_for: string;
        booking_id: string;
        payment_id: string;
      }>;
      console.log('[HostPayouts] Lignes host_payouts récupérées:', rows.length, 'host_id:', user.id);

      if (rows.length === 0) {
        setPayouts([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }

      // Récupérer les infos booking (dates + titre propriété) et payment séparément pour éviter les soucis de RLS sur les jointures
      const bookingIds = [...new Set(rows.map((r) => r.booking_id))];
      const paymentIds = [...new Set(rows.map((r) => r.payment_id))];

      const [bookingsRes, paymentsRes] = await Promise.all([
        supabase.from('bookings').select('id, check_in_date, check_out_date, property_id, status').in('id', bookingIds),
        supabase.from('payments').select('id, status, paid_at').in('id', paymentIds),
      ]);

      const bookingsMap = new Map(
        (bookingsRes.data ?? []).map((b: { id: string; check_in_date: string; check_out_date: string; property_id: string; status?: string }) => [b.id, b])
      );
      const paymentsMap = new Map(
        (paymentsRes.data ?? []).map((p: { id: string; status: string; paid_at: string | null }) => [p.id, p])
      );

      const propertyIds = [...new Set((bookingsRes.data ?? []).map((b: { property_id: string }) => b.property_id).filter(Boolean))];
      let propertiesMap = new Map<string, { title: string }>();
      if (propertyIds.length > 0) {
        const { data: props } = await supabase.from('properties').select('id, title').in('id', propertyIds);
        propertiesMap = new Map((props ?? []).map((p: { id: string; title: string }) => [p.id, { title: p.title }]));
      }

      // Après un transfert, l'ancien hôte ne lit plus la réservation : dates et titre viennent d'ici.
      type Stay = { booking_id: string; check_in_date: string; check_out_date: string; property_title: string };
      const missing = rows.some((r) => !bookingsMap.has(r.booking_id));
      const { data: stays } = missing ? await (supabase as any).rpc('my_payout_stays') : { data: [] };
      const staysMap = new Map<string, Stay>(((stays ?? []) as Stay[]).map((s) => [s.booking_id, s]));

      // Espèces ou réservation annulée : rien à verser, on ne l'affiche pas comme « en attente ».
      const paidOnline = await bookingsPaidOnline('property', bookingIds);
      const owedRows = rows.filter((r) => {
        const b = bookingsMap.get(r.booking_id) as { status?: string } | undefined;
        if (!b) return r.admin_payment_status === 'paid' || paidOnline.has(r.booking_id);
        return isPayoutOwed(r.admin_payment_status, b.status, paidOnline.has(r.booking_id));
      });

      const payoutsWithDetails: PayoutRow[] = owedRows.map((r) => {
        const stay = staysMap.get(r.booking_id);
        const booking = bookingsMap.get(r.booking_id) ?? (stay ? { ...stay, property_id: null } : undefined);
        const payment = paymentsMap.get(r.payment_id);
        const prop = booking?.property_id
          ? propertiesMap.get(booking.property_id)
          : stay
            ? { title: stay.property_title }
            : null;
        return {
          id: r.id,
          host_amount: r.host_amount,
          payout_details: r.payout_details as PayoutRow['payout_details'],
          admin_payment_status: r.admin_payment_status,
          admin_paid_at: r.admin_paid_at,
          scheduled_for: r.scheduled_for,
          booking: booking
            ? {
                check_in_date: booking.check_in_date,
                check_out_date: booking.check_out_date,
                properties: prop ? { title: prop.title } : null,
              }
            : null,
          payment: payment ? { status: payment.status, paid_at: payment.paid_at } : null,
          transferred: !bookingsMap.has(r.booking_id) && !!stay,
          cohostRole:
            r.host_id !== user.id
              ? 'as_cohost'
              : r.beneficiary_user_id && r.beneficiary_user_id !== user.id
                ? 'to_cohost'
                : null,
        };
      });

      setPayouts(payoutsWithDetails);
    } catch (e) {
      console.error('[HostPayouts] Erreur chargement paiements hôte:', e);
      setPayouts([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    loadPayouts();
  }, [loadPayouts]);

  const onRefresh = () => {
    setRefreshing(true);
    loadPayouts();
  };

  const pendingCount = payouts.filter((p) => p.admin_payment_status !== 'paid').length;
  const paidCount = payouts.filter((p) => p.admin_payment_status === 'paid').length;
  const totalPending = payouts
    .filter((p) => p.admin_payment_status !== 'paid')
    .reduce((s, p) => s + p.host_amount, 0);

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={HOST_COLORS.primary} />
          <Text style={styles.loadingText}>Chargement...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Ionicons name="wallet" size={28} color={HOST_COLORS.primary} />
        <Text style={styles.title}>Mes paiements</Text>
        <Text style={styles.subtitle}>Suivez le versement de vos gains par AkwaHome</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, TAB_BAR_SPACE_STYLE]}
        onScroll={onTabScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[HOST_COLORS.primary]} />
        }
      >
        <View style={styles.statsRow}>
          <View style={[styles.statCard, styles.statPending]}>
            <Ionicons name="time-outline" size={24} color="#b45309" />
            <Text style={styles.statValue}>{pendingCount}</Text>
            <Text style={styles.statLabel}>En attente</Text>
            <Text style={styles.statAmount}>{formatPrice(totalPending)}</Text>
          </View>
          <View style={[styles.statCard, styles.statPaid]}>
            <Ionicons name="checkmark-circle" size={24} color="#15803d" />
            <Text style={styles.statValue}>{paidCount}</Text>
            <Text style={styles.statLabel}>Versés</Text>
          </View>
        </View>

        {payouts.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="wallet-outline" size={48} color="#9ca3af" />
            <Text style={styles.emptyTitle}>Aucun paiement</Text>
            <Text style={styles.emptyText}>
              Vos paiements apparaîtront ici une fois les réservations payées par les voyageurs.
            </Text>
          </View>
        ) : (
          payouts.map((p) => {
            const title = p.booking?.properties?.title ?? 'Résidence';
            // Un versement n'existe qu'après le paiement du voyageur (le co-hôte ne lit pas les paiements).
            const guestPaid =
              p.payment?.status === 'completed' || !!p.payment?.paid_at || p.cohostRole === 'as_cohost' || p.transferred;
            const adminPaid = p.admin_payment_status === 'paid';
            const dates =
              p.booking?.check_in_date && p.booking?.check_out_date
                ? `${formatDate(p.booking.check_in_date)} - ${formatDate(p.booking.check_out_date)}`
                : '–';

            return (
              <View key={p.id} style={styles.card}>
                <View style={styles.cardRow}>
                  <View style={styles.cardIcon}>
                    <Ionicons name="home" size={22} color={HOST_COLORS.primary} />
                  </View>
                  <View style={styles.cardBody}>
                    <Text style={styles.cardTitle}>{title}</Text>
                    <Text style={styles.cardDates}>{dates}</Text>
                    <View style={styles.badges}>
                      {p.cohostRole ? (
                        <View style={[styles.badge, styles.badgeOutline]}>
                          <Text style={styles.badgeText}>
                            {p.cohostRole === 'to_cohost' ? 'Versé à votre co-hôte' : 'Co-gestion'}
                          </Text>
                        </View>
                      ) : null}
                      <View style={[styles.badge, guestPaid ? styles.badgeSuccess : styles.badgeMuted]}>
                        <Text style={styles.badgeText}>
                          {guestPaid ? 'Voyageur a payé' : 'Paiement voyageur en attente'}
                        </Text>
                      </View>
                      <View style={[styles.badge, adminPaid ? styles.badgeSuccess : styles.badgeOutline]}>
                        <Text style={[styles.badgeText, adminPaid && styles.badgeTextSuccess]}>
                          {adminPaid ? 'Versé par AkwaHome' : 'En attente de versement'}
                        </Text>
                      </View>
                    </View>
                    {p.payout_details?.penalties_deducted && p.payout_details.penalties_deducted > 0 && (
                      <View style={styles.penaltyRow}>
                        <Text style={styles.penaltyLabel}>
                          {p.payout_details.penalty_retention_label || 'Retenue pour pénalité d\'annulation'}
                        </Text>
                        <Text style={styles.penaltyAmount}>-{formatPrice(p.payout_details.penalties_deducted)}</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.cardRight}>
                    <Text style={styles.amount}>{formatPrice(p.host_amount)}</Text>
                    {adminPaid && p.admin_paid_at && (
                      <Text style={styles.paidAt}>Versé le {formatDate(p.admin_paid_at)}</Text>
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 12, color: '#64748b' },
  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  title: { fontSize: 22, fontWeight: '700', color: '#0f172a', marginTop: 8 },
  subtitle: { fontSize: 14, color: '#64748b', marginTop: 4 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 32 },
  statsRow: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  statCard: { flex: 1, padding: 16, borderRadius: 12 },
  statPending: { backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fcd34d' },
  statPaid: { backgroundColor: '#dcfce7', borderWidth: 1, borderColor: '#86efac' },
  statValue: { fontSize: 24, fontWeight: '700', color: '#0f172a', marginTop: 8 },
  statLabel: { fontSize: 12, color: '#64748b', marginTop: 2 },
  statAmount: { fontSize: 13, fontWeight: '600', color: '#b45309', marginTop: 4 },
  empty: { alignItems: 'center', paddingVertical: 48 },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: '#475569', marginTop: 16 },
  emptyText: { fontSize: 14, color: '#64748b', textAlign: 'center', marginTop: 8, paddingHorizontal: 24 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  cardRow: { flexDirection: 'row', alignItems: 'flex-start' },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: HOST_COLORS.light,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardBody: { flex: 1 },
  cardTitle: { fontSize: 16, fontWeight: '600', color: '#0f172a' },
  cardDates: { fontSize: 13, color: '#64748b', marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  badgeSuccess: { backgroundColor: HOST_COLORS.light },
  badgeMuted: { backgroundColor: '#f1f5f9' },
  badgeOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#cbd5e1' },
  badgeText: { fontSize: 11, color: '#475569' },
  badgeTextSuccess: { color: HOST_COLORS.primary, fontWeight: '600' },
  cardRight: { alignItems: 'flex-end' },
  amount: { fontSize: 17, fontWeight: '700', color: HOST_COLORS.primary },
  paidAt: { fontSize: 11, color: '#64748b', marginTop: 4 },
  penaltyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#fef3c7',
  },
  penaltyLabel: { fontSize: 12, color: '#b45309', fontWeight: '500' },
  penaltyAmount: { fontSize: 13, fontWeight: '600', color: '#b45309' },
});

export default HostPayoutsScreen;
