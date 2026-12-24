import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NavigationContainerRef } from '@react-navigation/native';
import { useAuth } from '../services/AuthContext';
import { supabase } from '../services/supabase';
import type { RootStackParamList } from '../types';

/**
 * À l'ouverture de l'app : si un séjour (ou une location) s'est terminé il y a
 * moins de 30 jours sans avis, propose « Comment s'est passé votre séjour ? ».
 * Une seule fois par réservation (« Plus tard » ne la repropose pas).
 */

const DISMISSED_KEY = 'review_prompt_dismissed_v1';
const WINDOW_DAYS = 30;
const DELAY_MS = 5000;
const BLOCKED_ROUTES = new Set(['Auth', 'MyBookings', 'Messaging', 'Booking', 'Payment']);

type Target = { kind: 'property' | 'vehicle'; bookingId: string; title: string };

const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function readDismissed(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(DISMISSED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

async function addDismissed(id: string) {
  const list = await readDismissed();
  if (!list.includes(id)) list.push(id);
  await AsyncStorage.setItem(DISMISSED_KEY, JSON.stringify(list.slice(-100)));
}

async function findTarget(userId: string): Promise<Target | null> {
  const today = new Date();
  const since = ymd(new Date(today.getTime() - WINDOW_DAYS * 24 * 3600 * 1000));
  const todayStr = ymd(today);
  const dismissed = new Set(await readDismissed());

  const [{ data: stays }, { data: rentals }] = await Promise.all([
    supabase
      .from('bookings')
      .select('id, check_out_date, properties(title)')
      .eq('guest_id', userId)
      .in('status', ['confirmed', 'completed'])
      .lt('check_out_date', todayStr)
      .gte('check_out_date', since)
      .order('check_out_date', { ascending: false })
      .limit(5),
    supabase
      .from('vehicle_bookings')
      .select('id, end_date, vehicles(title, brand, model)')
      .eq('renter_id', userId)
      .eq('status', 'completed')
      .lt('end_date', todayStr)
      .gte('end_date', since)
      .order('end_date', { ascending: false })
      .limit(5),
  ]);

  const stayList = ((stays || []) as any[]).filter((b) => !dismissed.has(b.id));
  const rentalList = ((rentals || []) as any[]).filter((b) => !dismissed.has(b.id));

  if (stayList.length) {
    const { data: done } = await supabase
      .from('reviews')
      .select('booking_id')
      .eq('reviewer_id', userId)
      .in('booking_id', stayList.map((b) => b.id));
    const reviewed = new Set(((done || []) as any[]).map((r) => r.booking_id));
    const b = stayList.find((x) => !reviewed.has(x.id));
    if (b) return { kind: 'property', bookingId: b.id, title: b.properties?.title || 'votre logement' };
  }

  if (rentalList.length) {
    const { data: done } = await supabase
      .from('vehicle_reviews')
      .select('booking_id')
      .eq('reviewer_id', userId)
      .in('booking_id', rentalList.map((b) => b.id));
    const reviewed = new Set(((done || []) as any[]).map((r) => r.booking_id));
    const b = rentalList.find((x) => !reviewed.has(x.id));
    if (b) {
      const v = b.vehicles || {};
      const title = (v.title || '').trim() || [v.brand, v.model].filter(Boolean).join(' ') || 'votre véhicule';
      return { kind: 'vehicle', bookingId: b.id, title };
    }
  }
  return null;
}

const ReviewPrompt: React.FC<{
  navigationRef: NavigationContainerRef<RootStackParamList>;
  suppressed?: boolean;
}> = ({ navigationRef, suppressed }) => {
  const { user } = useAuth();
  const [target, setTarget] = useState<Target | null>(null);
  const checkedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!user || suppressed || checkedFor.current === user.id) return;
    checkedFor.current = user.id;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const t = await findTarget(user.id);
        if (cancelled || !t) return;
        const route = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined;
        if (route && BLOCKED_ROUTES.has(route)) return;
        setTarget(t);
      } catch {
        // silencieux : simple suggestion
      }
    }, DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, suppressed, navigationRef]);

  useEffect(() => {
    if (!user) {
      checkedFor.current = null;
      setTarget(null);
    }
  }, [user]);

  if (!target) return null;

  const later = async () => {
    const id = target.bookingId;
    setTarget(null);
    await addDismissed(id);
  };

  const review = async () => {
    const t = target;
    setTarget(null);
    await addDismissed(t.bookingId);
    if (navigationRef.isReady()) {
      navigationRef.navigate('MyBookings', { reviewBookingId: t.bookingId, reviewKind: t.kind });
    }
  };

  const isVehicle = target.kind === 'vehicle';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={later}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Ionicons name="star" size={28} color="#FF7A1A" />
          </View>
          <Text style={styles.title}>
            {isVehicle ? "Comment s'est passée votre location ?" : "Comment s'est passé votre séjour ?"}
          </Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            « {target.title} »
          </Text>
          <Text style={styles.body}>Une note suffit, ça prend 10 secondes. Votre avis aide les autres voyageurs.</Text>
          <TouchableOpacity style={styles.primary} onPress={review} accessibilityRole="button">
            <Text style={styles.primaryText}>Donner mon avis</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={later} accessibilityRole="button">
            <Text style={styles.secondaryText}>Plus tard</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFF1E6',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 19, fontWeight: '700', color: '#24170B', textAlign: 'center' },
  subtitle: { fontSize: 15, fontWeight: '600', color: '#7A6A5A', textAlign: 'center', marginTop: 6 },
  body: { fontSize: 14, color: '#7A6A5A', textAlign: 'center', marginTop: 10, lineHeight: 20 },
  primary: {
    marginTop: 20,
    alignSelf: 'stretch',
    backgroundColor: '#FF7A1A',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondary: { marginTop: 8, paddingVertical: 10, alignSelf: 'stretch', alignItems: 'center' },
  secondaryText: { color: '#7A6A5A', fontSize: 15, fontWeight: '600' },
});

export default ReviewPrompt;
