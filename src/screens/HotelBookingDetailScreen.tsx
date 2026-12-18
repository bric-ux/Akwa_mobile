import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DirectionsLink from '../components/DirectionsLink';
import { useFocusEffect, useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { useAuth } from '../services/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import {
  notifyHotelBookingCancelledByGuest,
  notifyHotelBookingStatusChange,
} from '../services/hotelBookingNotifications';
import { HOTEL_COLORS } from '../constants/colors';
import HotelInvoiceCard, { type HotelInvoiceData } from '../components/HotelInvoiceCard';
import type { RootStackParamList } from '../types';

type Route = RouteProp<RootStackParamList, 'HotelBookingDetail'>;

function nightsBetween(checkIn: string, checkOut: string): number {
  const a = new Date(checkIn + 'T12:00:00');
  const b = new Date(checkOut + 'T12:00:00');
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24)));
}

export default function HotelBookingDetailScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<Route>();
  const { user } = useAuth();
  const { t } = useLanguage();
  const { bookingId, role } = route.params;
  const isHost = role === 'host';

  const [loading, setLoading] = useState(true);
  const [invoice, setInvoice] = useState<HotelInvoiceData | null>(null);
  const [raw, setRaw] = useState<any>(null);
  const [acting, setActing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: booking, error } = await supabase
        .from('hotel_bookings')
        .select(
          `
          id, booking_code, check_in_date, check_out_date, guests_count,
          total_price, host_net_amount, status, payment_method, payment_status, cash_due_amount, paid_at,
          message_to_host, created_at, guest_id, establishment_id,
          hotel_establishments ( id, title, host_id, address ),
          hotel_booking_items (
            quantity, price_per_night, cleaning_fee, line_total,
            hotel_room_types ( name, taxes_per_night )
          )
        `,
        )
        .eq('id', bookingId)
        .maybeSingle();
      if (error) throw error;
      if (!booking) {
        setInvoice(null);
        setRaw(null);
        return;
      }

      let travelerName: string | undefined;
      if (booking.guest_id) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('first_name, last_name')
          .eq('user_id', booking.guest_id)
          .maybeSingle();
        if (profile) {
          travelerName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim();
        }
      }

      const item = (booking.hotel_booking_items as any[])?.[0];
      const room = item?.hotel_room_types;
      const est = booking.hotel_establishments as any;
      const nights = nightsBetween(booking.check_in_date, booking.check_out_date);
      const pricePerNight = Number(item?.price_per_night || 0);
      const cleaningFee = Number(item?.cleaning_fee || 0);
      const taxesPerNight = Number(room?.taxes_per_night || 0);
      const taxesTotal = taxesPerNight * nights;
      const nightsLine = pricePerNight * nights;
      const total = Number(booking.total_price || 0);
      const serviceFee = Math.max(0, Math.round(total - nightsLine - taxesTotal - cleaningFee));

      setRaw(booking);
      setInvoice({
        bookingCode: booking.booking_code,
        hotelTitle: est?.title || t('hotel.defaultTitle'),
        roomName: room?.name || t('hotel.defaultRoom'),
        checkIn: booking.check_in_date,
        checkOut: booking.check_out_date,
        nights,
        guests: booking.guests_count,
        pricePerNight,
        cleaningFee,
        taxesTotal,
        total,
        serviceFee,
        hostNetAmount:
          (booking as any).host_net_amount != null
            ? Number((booking as any).host_net_amount)
            : null,
        paymentMethod: booking.payment_method,
        paymentStatus: (booking as any).payment_status || 'unpaid',
        cashDue: (booking as any).cash_due_amount,
        status: booking.status,
        travelerName,
        createdAt: booking.created_at,
      });
    } catch (e) {
      console.error('HotelBookingDetail load:', e);
      Alert.alert(
        t('common.error'),
        e instanceof Error ? e.message : t('booking.loadError'),
      );
    } finally {
      setLoading(false);
    }
  }, [bookingId, t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const updateBooking = async (
    patch: Record<string, unknown>,
    successMsg: string,
    notifyStatus?: 'confirmed' | 'cancelled',
  ) => {
    setActing(true);
    try {
      const { error } = await supabase
        .from('hotel_bookings')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', bookingId);
      if (error) throw error;
      if (notifyStatus) {
        notifyHotelBookingStatusChange(bookingId, notifyStatus).catch(() => {});
      }
      Alert.alert(t('common.ok'), successMsg);
      await load();
    } catch (e) {
      Alert.alert(
        t('common.error'),
        e instanceof Error ? e.message : t('booking.actionImpossible'),
      );
    } finally {
      setActing(false);
    }
  };

  const confirm = () =>
    void updateBooking({ status: 'confirmed' }, t('booking.confirmedShort'), 'confirmed');
  const refuse = () =>
    Alert.alert(t('booking.refuse'), t('booking.refuseConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('booking.refuse'),
        style: 'destructive',
        onPress: () =>
          void updateBooking(
            {
              status: 'cancelled',
              cancelled_at: new Date().toISOString(),
              cancelled_by: user?.id,
            },
            t('booking.refused'),
            'cancelled',
          ),
      },
    ]);
  const markPaid = () =>
    Alert.alert(t('booking.cashCollection'), t('booking.cashCollectionConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('booking.markPaid'),
        onPress: () =>
          void updateBooking(
            {
              payment_status: 'paid',
              paid_at: new Date().toISOString(),
              paid_by: user?.id,
              status: raw?.status === 'confirmed' ? 'confirmed' : raw?.status,
            },
            t('booking.paymentRecorded'),
          ),
      },
    ]);
  const cancelAsGuest = () => {
    const payStatus = String((raw as any)?.payment_status || 'unpaid').toLowerCase();
    if (payStatus === 'paid' || Number((raw as any)?.cash_due_amount) > 0) {
      Alert.alert(t('booking.cancelImpossible'), t('booking.cancelPaidOnline'));
      return;
    }
    Alert.alert(t('common.cancel'), t('booking.cancelRequestConfirm'), [
      { text: t('common.no'), style: 'cancel' },
      {
        text: t('booking.cancelYes'),
        style: 'destructive',
        onPress: async () => {
          setActing(true);
          try {
            const { error } = await supabase
              .from('hotel_bookings')
              .update({
                status: 'cancelled',
                cancelled_at: new Date().toISOString(),
                cancelled_by: user?.id,
                updated_at: new Date().toISOString(),
              })
              .eq('id', bookingId)
              .neq('payment_status', 'paid');
            if (error) throw error;
            notifyHotelBookingCancelledByGuest(bookingId).catch(() => {});
            Alert.alert(t('common.ok'), t('booking.cancelled'));
            await load();
          } catch (e) {
            Alert.alert(
              t('common.error'),
              e instanceof Error ? e.message : t('booking.actionImpossible'),
            );
          } finally {
            setActing(false);
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('booking.hotelTitle')}</Text>
        <View style={{ width: 44 }} />
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={HOTEL_COLORS.primary} />
      ) : !invoice ? (
        <Text style={styles.empty}>{t('booking.notFound')}</Text>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <HotelInvoiceCard data={invoice} variant={isHost ? 'host' : 'traveler'} />

          {!isHost ? (
            <DirectionsLink
              kind="hotel"
              listingId={raw?.establishment_id}
              status={raw?.status}
              endDate={raw?.check_out_date}
              detailed
              style={{ marginTop: 12 }}
            />
          ) : null}

          {raw?.message_to_host ? (
            <View style={styles.msgBox}>
              <Text style={styles.msgLabel}>{t('booking.message')}</Text>
              <Text style={styles.msgText}>{raw.message_to_host}</Text>
            </View>
          ) : null}

          {isHost && raw?.status === 'pending' ? (
            <View style={styles.actions}>
              <TouchableOpacity
                style={[styles.btn, styles.btnConfirm]}
                onPress={confirm}
                disabled={acting}
              >
                <Text style={styles.btnTextLight}>{t('common.confirm')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, styles.btnRefuse]}
                onPress={refuse}
                disabled={acting}
              >
                <Text style={styles.btnTextDark}>{t('booking.refuse')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {isHost &&
          (raw?.payment_method === 'cash' || Number((raw as any)?.cash_due_amount) > 0) &&
          (raw as any)?.payment_status !== 'paid' &&
          raw?.status !== 'cancelled' ? (
            <TouchableOpacity
              style={[styles.btn, styles.btnCash]}
              onPress={markPaid}
              disabled={acting}
            >
              <Ionicons name="cash" size={18} color="#fff" />
              <Text style={styles.btnTextLight}>{t('booking.collectCash')}</Text>
            </TouchableOpacity>
          ) : null}

          {!isHost &&
          raw?.status === 'pending' &&
          String((raw as any)?.payment_status || 'unpaid') !== 'paid' ? (
            <TouchableOpacity
              style={[styles.btn, styles.btnRefuse]}
              onPress={cancelAsGuest}
              disabled={acting}
            >
              <Text style={styles.btnTextDark}>{t('booking.cancelRequest')}</Text>
            </TouchableOpacity>
          ) : null}

          {acting ? (
            <ActivityIndicator style={{ marginTop: 16 }} color={HOTEL_COLORS.primary} />
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F5F2' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e5e5',
  },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '600', color: '#333' },
  empty: { marginTop: 40, textAlign: 'center', color: '#666' },
  content: { padding: 16, paddingBottom: 40 },
  msgBox: {
    marginTop: 14,
    padding: 14,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  msgLabel: { fontSize: 12, fontWeight: '700', color: '#94a3b8', marginBottom: 6 },
  msgText: { fontSize: 14, color: '#334155', lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 12,
  },
  btnConfirm: { backgroundColor: '#16a34a', flex: 1, marginTop: 16 },
  btnRefuse: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    flex: 1,
    marginTop: 16,
  },
  btnCash: { backgroundColor: HOTEL_COLORS.primary, marginTop: 12 },
  btnTextLight: { color: '#fff', fontWeight: '700', fontSize: 15 },
  btnTextDark: { color: '#334155', fontWeight: '700', fontSize: 15 },
});
