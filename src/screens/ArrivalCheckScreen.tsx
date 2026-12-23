import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { useAuth } from '../services/AuthContext';

const ORANGE = '#FF7A1A';
const GREEN = '#2E7D32';

type Check = {
  guest_status: 'arrived' | 'problem' | null;
  guest_note: string | null;
  guest_answered_at: string | null;
  host_status: 'arrived' | 'problem' | null;
  host_note: string | null;
  host_answered_at: string | null;
};

type BookingInfo = {
  id: string;
  guest_id: string;
  check_in_date: string;
  check_out_date: string;
  booking_code: string | null;
  property: { id: string; title: string; host_id: string; check_in_time: string | null; photo: string | null } | null;
  guestName: string;
};

const fmtDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Confirmation d'arrivée : ouverte depuis la notification, pour le voyageur comme pour l'hôte. */
export default function ArrivalCheckScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const bookingId: string = route.params?.bookingId;
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [booking, setBooking] = useState<BookingInfo | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [showProblem, setShowProblem] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: b } = await supabase
      .from('bookings')
      .select('id, guest_id, check_in_date, check_out_date, booking_code, properties(id, title, host_id, check_in_time, property_photos(url, display_order, is_main))')
      .eq('id', bookingId)
      .maybeSingle();
    const { data: c } = await supabase.from('booking_arrival_checks').select('*').eq('booking_id', bookingId).maybeSingle();
    let guestName = 'Votre voyageur';
    if (b?.guest_id) {
      const { data: g } = await supabase.from('profiles').select('first_name').eq('user_id', b.guest_id).maybeSingle();
      if (g?.first_name) guestName = String(g.first_name).trim();
    }
    if (b) {
      const p: any = (b as any).properties;
      const photos: any[] = Array.isArray(p?.property_photos) ? [...p.property_photos] : [];
      photos.sort((x, y) => Number(!!y.is_main) - Number(!!x.is_main) || (x.display_order ?? 0) - (y.display_order ?? 0));
      setBooking({
        id: b.id,
        guest_id: b.guest_id,
        check_in_date: b.check_in_date,
        check_out_date: b.check_out_date,
        booking_code: (b as any).booking_code ?? null,
        property: p ? { id: p.id, title: p.title, host_id: p.host_id, check_in_time: p.check_in_time, photo: photos[0]?.url ?? null } : null,
        guestName,
      });
    } else {
      setBooking(null);
    }
    setCheck((c as Check) ?? null);
    setLoading(false);
  }, [bookingId]);

  useEffect(() => {
    void load();
  }, [load]);

  const isGuest = !!user && booking?.guest_id === user.id;
  const myStatus = isGuest ? check?.guest_status : check?.host_status;
  const myNote = isGuest ? check?.guest_note : check?.host_note;
  const myAt = isGuest ? check?.guest_answered_at : check?.host_answered_at;
  const otherStatus = isGuest ? check?.host_status : check?.guest_status;

  const answer = async (status: 'arrived' | 'problem') => {
    if (status === 'problem' && !note.trim()) {
      Alert.alert('Décrivez le problème', 'Quelques mots suffisent pour que notre équipe puisse vous aider.');
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc('confirm_booking_arrival', {
      p_booking_id: bookingId,
      p_status: status,
      p_note: status === 'problem' ? note.trim() : null,
    });
    setSaving(false);
    if (error) {
      const msg = String(error.message || '');
      Alert.alert(
        'Réponse impossible',
        msg.includes('outside arrival window')
          ? 'La confirmation s’ouvre le jour de l’arrivée.'
          : msg.includes('forbidden')
            ? 'Cette réservation n’est pas liée à votre compte.'
            : 'Réessayez dans un instant.',
      );
      return;
    }
    setShowProblem(false);
    setEditing(false);
    setNote('');
    await load();
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={ORANGE} />
      </SafeAreaView>
    );
  }

  const title = isGuest ? 'Êtes-vous bien entré dans le logement ?' : `${booking?.guestName ?? 'Votre voyageur'} est-il bien arrivé ?`;

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))} hitSlop={12}>
          <Ionicons name="arrow-back" size={24} color="#222" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Arrivée</Text>
        <View style={{ width: 24 }} />
      </View>

      {!booking ? (
        <View style={styles.center}>
          <Text style={styles.muted}>Réservation introuvable.</Text>
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.card}>
              {booking.property?.photo ? <Image source={{ uri: booking.property.photo }} style={styles.photo} /> : null}
              <View style={{ padding: 14 }}>
                <Text style={styles.propTitle} numberOfLines={2}>{booking.property?.title}</Text>
                <Text style={styles.muted}>
                  Arrivée {fmtDate(booking.check_in_date)}
                  {booking.property?.check_in_time ? ` · à partir de ${booking.property.check_in_time.slice(0, 5)}` : ''}
                </Text>
                {booking.booking_code ? <Text style={styles.code}>{booking.booking_code}</Text> : null}
              </View>
            </View>

            {myStatus && !editing ? (
              <View style={[styles.result, myStatus === 'arrived' ? styles.resultOk : styles.resultKo]}>
                <Ionicons
                  name={myStatus === 'arrived' ? 'checkmark-circle' : 'alert-circle'}
                  size={28}
                  color={myStatus === 'arrived' ? GREEN : '#C62828'}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.resultTitle}>
                    {myStatus === 'arrived'
                      ? isGuest ? 'Arrivée confirmée. Bon séjour !' : 'Arrivée du voyageur confirmée'
                      : 'Problème signalé à AkwaHome'}
                  </Text>
                  {myNote ? <Text style={styles.resultNote}>« {myNote} »</Text> : null}
                  {myStatus === 'problem' ? (
                    <Text style={styles.resultNote}>Notre équipe a été prévenue et revient vers vous rapidement.</Text>
                  ) : null}
                  {myAt ? <Text style={styles.small}>Répondu le {fmtTime(myAt)}</Text> : null}
                </View>
              </View>
            ) : (
              <>
                <Text style={styles.question}>{title}</Text>
                <Text style={styles.muted}>
                  {isGuest
                    ? 'Votre réponse rassure votre hôte et nous permet d’intervenir vite en cas de souci.'
                    : 'Votre réponse nous permet de suivre les arrivées et d’intervenir vite en cas de souci.'}
                </Text>

                {!showProblem ? (
                  <View style={{ gap: 10, marginTop: 18 }}>
                    <TouchableOpacity style={styles.primary} onPress={() => answer('arrived')} disabled={saving}>
                      {saving ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="checkmark" size={20} color="#fff" />
                          <Text style={styles.primaryText}>{isGuest ? 'Oui, je suis bien entré' : 'Oui, il est bien arrivé'}</Text>
                        </>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.secondary} onPress={() => setShowProblem(true)} disabled={saving}>
                      <Ionicons name="alert-circle-outline" size={20} color="#C62828" />
                      <Text style={styles.secondaryText}>{isGuest ? 'J’ai un problème' : 'Il y a un problème'}</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={{ marginTop: 18 }}>
                    <Text style={styles.label}>Que se passe-t-il ?</Text>
                    <TextInput
                      value={note}
                      onChangeText={setNote}
                      placeholder={isGuest ? 'Ex. : je n’arrive pas à joindre l’hôte, les clés ne sont pas là…' : 'Ex. : le voyageur ne s’est pas présenté…'}
                      multiline
                      maxLength={1000}
                      style={styles.input}
                      autoFocus
                    />
                    <TouchableOpacity style={[styles.primary, styles.danger]} onPress={() => answer('problem')} disabled={saving}>
                      {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Prévenir AkwaHome</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setShowProblem(false)} style={{ alignSelf: 'center', padding: 12 }}>
                      <Text style={styles.link}>Annuler</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}

            {myStatus && !editing ? (
              <TouchableOpacity onPress={() => setEditing(true)} style={{ alignSelf: 'center', padding: 12 }}>
                <Text style={styles.link}>Modifier ma réponse</Text>
              </TouchableOpacity>
            ) : null}

            {otherStatus ? (
              <Text style={[styles.small, { textAlign: 'center', marginTop: 8 }]}>
                {isGuest ? 'Votre hôte' : 'Le voyageur'} a {otherStatus === 'arrived' ? 'confirmé l’arrivée' : 'signalé un problème'}.
              </Text>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#FBF8F3' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#24170B' },
  content: { padding: 16, paddingBottom: 40 },
  card: { backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden', marginBottom: 22, borderWidth: 1, borderColor: '#EEE7DD' },
  photo: { width: '100%', height: 170, backgroundColor: '#eee' },
  propTitle: { fontSize: 16, fontWeight: '700', color: '#24170B', marginBottom: 4 },
  code: { marginTop: 6, fontSize: 12, color: '#7A6A5A', fontWeight: '600' },
  question: { fontSize: 22, fontWeight: '700', color: '#24170B', marginBottom: 6, letterSpacing: -0.3 },
  muted: { fontSize: 14, color: '#7A6A5A', lineHeight: 20 },
  small: { fontSize: 12, color: '#7A6A5A', marginTop: 6 },
  primary: { backgroundColor: ORANGE, borderRadius: 14, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  danger: { backgroundColor: '#C62828', marginTop: 12 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  secondary: { borderRadius: 14, paddingVertical: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#E9C7C7', backgroundColor: '#fff' },
  secondaryText: { color: '#C62828', fontSize: 16, fontWeight: '600' },
  label: { fontSize: 14, fontWeight: '600', color: '#24170B', marginBottom: 8 },
  input: { minHeight: 100, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#E5DED4', padding: 12, fontSize: 15, textAlignVertical: 'top' },
  link: { color: '#7A6A5A', fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
  result: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: 14, borderWidth: 1 },
  resultOk: { backgroundColor: '#EEF7EE', borderColor: '#CFE6CF' },
  resultKo: { backgroundColor: '#FDEEEE', borderColor: '#F2CFCF' },
  resultTitle: { fontSize: 16, fontWeight: '700', color: '#24170B' },
  resultNote: { fontSize: 14, color: '#5A4A3A', marginTop: 4 },
});
