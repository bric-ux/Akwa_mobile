import React, { useEffect, useMemo, useRef, useState } from 'react';
import { planRentalWindow } from '../services/planVehicles';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  Share,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useAuth } from '../services/AuthContext';
import { TripPotCard, TripShortlist, TripStayView } from '../components/trips/TripPanels';
import type { PlanStay } from '../services/planBuilder';
import {
  getTrip,
  getTripMembers,
  getTripMuted,
  getTripPot,
  getTripStay,
  leaveTrip,
  listTripMessages,
  markTripRead,
  sendTripMessage,
  setTripMuted,
  subscribeTrip,
  tripDates,
  tripInviteMessage,
  updateTrip,
  type Trip,
  type TripMember,
  type TripMessage,
  type TripPot,
  type TripStay,
} from '../services/trips';

type Tab = 'chat' | 'selection' | 'sejour';

/** Modifier les critères du voyage (organisateur). */
function EditTripModal({ trip, visible, onClose, onSaved }: { trip: Trip; visible: boolean; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(trip.name);
  const [checkIn, setCheckIn] = useState(trip.check_in ?? '');
  const [checkOut, setCheckOut] = useState(trip.check_out ?? '');
  const [guests, setGuests] = useState(String(trip.guests ?? ''));
  const [budget, setBudget] = useState(trip.budget ? String(trip.budget) : '');
  const [saving, setSaving] = useState(false);
  const dateOk = (d: string) => !d || /^\d{4}-\d{2}-\d{2}$/.test(d);
  const bad = !name.trim() || !dateOk(checkIn) || !dateOk(checkOut) || (!!checkIn && !!checkOut && checkOut <= checkIn);
  const save = async () => {
    setSaving(true);
    try {
      await updateTrip(trip.id, {
        name: name.trim(),
        check_in: checkIn || null,
        check_out: checkOut || null,
        guests: Math.max(1, Math.min(30, Number(guests) || 1)),
        budget: Number(budget.replace(/\D/g, '')) || null,
      });
      onSaved();
      onClose();
    } catch {
      Alert.alert('Modification impossible');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetBg}>
        <View style={[styles.sheet, { paddingBottom: 30 }]}>
          <Text style={styles.title}>Modifier le voyage</Text>
          <Text style={styles.editLabel}>Nom</Text>
          <TextInput value={name} onChangeText={setName} maxLength={80} style={styles.editInput} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.editLabel}>Arrivée (AAAA-MM-JJ)</Text>
              <TextInput value={checkIn} onChangeText={setCheckIn} placeholder="2026-12-20" style={styles.editInput} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.editLabel}>Départ</Text>
              <TextInput value={checkOut} onChangeText={setCheckOut} placeholder="2026-12-22" style={styles.editInput} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.editLabel}>Personnes</Text>
              <TextInput value={guests} onChangeText={setGuests} keyboardType="number-pad" style={styles.editInput} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.editLabel}>Budget (FCFA)</Text>
              <TextInput value={budget} onChangeText={setBudget} keyboardType="number-pad" placeholder="À décider" style={styles.editInput} />
            </View>
          </View>
          <TouchableOpacity
            style={[styles.sheetBtn, { backgroundColor: GREEN, borderColor: GREEN, marginTop: 18 }, (bad || saving) && { opacity: 0.5 }]}
            disabled={bad || saving}
            onPress={save}
          >
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={[styles.sheetBtnText, { color: '#fff' }]}>Enregistrer</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} style={{ alignSelf: 'center', marginTop: 12 }}>
            <Text style={styles.link}>Annuler</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const GREEN = '#2E7D32';
const COLORS = ['#1F7A5C', '#B0457A', '#C2410C', '#2563EB', '#7C3AED', '#0E7490', '#A16207', '#BE123C'];
const colorOf = (id: string) => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
const hour = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const t = new Date();
  if (d.toDateString() === t.toDateString()) return "Aujourd'hui";
  t.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
};

function Avatar({ m, size = 32 }: { m: TripMember; size?: number }) {
  if (m.avatar_url) return <Image source={{ uri: m.avatar_url }} style={{ width: size, height: size, borderRadius: size / 2 }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colorOf(m.user_id), alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.42 }}>{m.first_name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

/** Un voyage de groupe : qui vient, où, quand, et la discussion. */
export default function TripScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const id: string = route.params?.id;
  const [trip, setTrip] = useState<Trip | null | undefined>(undefined);
  const [members, setMembers] = useState<TripMember[]>([]);
  const [messages, setMessages] = useState<TripMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [invite, setInvite] = useState(!!route.params?.invite);
  const [tab, setTab] = useState<Tab>((route.params?.tab as Tab) || 'chat');
  const [pot, setPot] = useState<TripPot | null>(null);
  const [stay, setStay] = useState<TripStay | null | undefined>(undefined);
  const [itemsKey, setItemsKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [muted, setMuted] = useState(false);
  const list = useRef<FlatList>(null);

  const refreshTrip = async () => {
    const t = await getTrip(id);
    setTrip(t);
    if (t?.group_payment_id) getTripPot(id).then(setPot).catch(() => setPot(null));
    else setPot(null);
    if (t?.status === 'booked') getTripStay(id).then(setStay).catch(() => setStay(null));
  };

  useEffect(() => {
    if (route.params?.tab) setTab(route.params.tab as Tab);
  }, [route.params?.tab]);

  useEffect(() => {
    if (!user || !id) return;
    let cancelled = false;
    Promise.all([getTrip(id), getTripMembers(id), listTripMessages(id)]).then(([t, m, msgs]) => {
      if (cancelled) return;
      setTrip(t);
      setMembers(m);
      setMessages(msgs);
      if (t?.group_payment_id) getTripPot(id).then((p) => !cancelled && setPot(p)).catch(() => {});
      if (t?.status === 'booked') {
        getTripStay(id).then((x) => !cancelled && setStay(x)).catch(() => setStay(null));
        if (!route.params?.tab) setTab('sejour');
      }
    });
    getTripMuted(id, user.id).then((m) => !cancelled && setMuted(m));
    const off = subscribeTrip(
      id,
      (m) => {
        setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        if (m.kind === 'system') {
          getTripMembers(id).then(setMembers);
          refreshTrip();
          setItemsKey((k) => k + 1);
        }
        markTripRead(id, user.id);
      },
      () => setItemsKey((k) => k + 1),
    );
    markTripRead(id, user.id);
    return () => {
      cancelled = true;
      off();
    };
  }, [id, user?.id]);

  const names = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members]);

  const send = async () => {
    const text = draft.trim();
    if (!text || !user || sending) return;
    setSending(true);
    try {
      const m = await sendTripMessage(id, user.id, text);
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  if (trip === undefined) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={GREEN} style={{ marginTop: 60 }} />
      </SafeAreaView>
    );
  }
  if (!trip) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={{ padding: 24, alignItems: 'center', gap: 12 }}>
          <Text style={styles.title}>Ce voyage n'existe pas, ou vous n'en faites pas partie.</Text>
          <TouchableOpacity onPress={() => navigation.navigate('Trips')}>
            <Text style={styles.link}>Mes voyages</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const inviteText = trip.code ? tripInviteMessage({ name: trip.name, code: trip.code, place_name: trip.place_name }) : '';
  const isOrganizer = trip.organizer_id === user?.id;
  const tabs: { key: Tab; label: string }[] = [
    { key: 'chat', label: 'Discussion' },
    { key: 'selection', label: trip.status === 'planning' ? 'Sélection' : 'Le choix' },
    ...(trip.status === 'booked' ? [{ key: 'sejour' as Tab, label: 'Séjour' }] : []),
  ];
  const launchPot = (stayToPay: PlanStay) =>
    navigation.navigate('PropertyDetails', {
      propertyId: stayToPay.id,
      checkIn: trip.check_in ?? undefined,
      checkOut: trip.check_out ?? undefined,
      adults: Math.max(1, trip.guests ?? members.length),
      children: 0,
      babies: 0,
      openBookingModal: true,
      planVehicleId: trip.chosen_vehicle_id ?? undefined,
      planShares: Math.min(10, members.length),
      trip: { id: trip.id, members: members.map((m) => ({ user_id: m.user_id, first_name: m.first_name })) },
    });
  const launchVehiclePot = (vehicleId: string) => {
    const win = trip.check_in && trip.check_out ? planRentalWindow(trip.check_in, trip.check_out) : null;
    navigation.navigate('VehicleBooking', {
      vehicleId,
      startDateTime: win?.startDateTime,
      endDateTime: win?.endDateTime,
      trip: { id: trip.id, members: members.map((m) => ({ user_id: m.user_id, first_name: m.first_name })) },
    });
  };
  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    try {
      await setTripMuted(trip.id, next);
    } catch {
      setMuted(!next);
    }
  };

  // Messages avec séparateurs de jour.
  const rows: ({ type: 'day'; key: string; label: string } | { type: 'msg'; key: string; m: TripMessage })[] = [];
  let lastDay = '';
  for (const m of messages) {
    const d = dayLabel(m.created_at);
    if (d !== lastDay) rows.push({ type: 'day', key: `d-${m.id}`, label: d });
    lastDay = d;
    rows.push({ type: 'msg', key: m.id, m });
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Trips'))} hitSlop={12}>
          <Ionicons name="chevron-back" size={26} color="#0f172a" />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1}>
            {trip.name}
          </Text>
          <Text style={styles.small} numberOfLines={1}>
            {[trip.place_name, tripDates(trip), trip.guests ? `${trip.guests} pers.` : null, trip.budget ? fcfa(trip.budget) : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        <TouchableOpacity onPress={toggleMute} hitSlop={8} style={{ padding: 4 }}>
          <Ionicons name={muted ? 'notifications-off-outline' : 'notifications-outline'} size={21} color="#475569" />
        </TouchableOpacity>
        {isOrganizer && trip.status === 'planning' && (
          <TouchableOpacity onPress={() => setEditing(true)} hitSlop={8} style={{ padding: 4 }}>
            <Ionicons name="create-outline" size={21} color="#475569" />
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.inviteBtn} onPress={() => setInvite(true)}>
          <Ionicons name="person-add" size={15} color="#fff" />
          <Text style={styles.inviteText}>Inviter</Text>
        </TouchableOpacity>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.membersBar} contentContainerStyle={{ gap: 8, paddingHorizontal: 14, alignItems: 'center' }}>
        {members.map((m) => (
          <View key={m.user_id} style={styles.memberChip}>
            <Avatar m={m} size={22} />
            <Text style={styles.memberName}>
              {m.first_name}
              {m.role === 'organizer' ? ' · orga' : ''}
            </Text>
          </View>
        ))}
        {trip.guests && members.length < trip.guests ? (
          <Text style={styles.small}>encore {trip.guests - members.length} à inviter</Text>
        ) : null}
      </ScrollView>
      <View style={styles.tabs}>
        {tabs.map((t) => (
          <TouchableOpacity key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabOn]}>
            <Text style={[styles.tabText, tab === t.key && { color: '#0f172a' }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {pot && trip.status === 'paying' && tab === 'chat' && (
        <View style={{ padding: 10, backgroundColor: '#F7F5F0' }}>
          <TripPotCard trip={trip} pot={pot} isOrganizer={isOrganizer} onChanged={refreshTrip} />
        </View>
      )}

      {tab === 'selection' && user && (
        <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 40 + insets.bottom }}>
          {pot && trip.status === 'paying' && <TripPotCard trip={trip} pot={pot} isOrganizer={isOrganizer} onChanged={refreshTrip} />}
          <TripShortlist
            trip={trip}
            members={members}
            userId={user.id}
            isOrganizer={isOrganizer}
            refreshKey={itemsKey}
            onLaunchPot={launchPot}
            onLaunchVehiclePot={launchVehiclePot}
          />
          {!isOrganizer && trip.status === 'planning' && (
            <TouchableOpacity
              style={{ alignSelf: 'center', padding: 8 }}
              onPress={() =>
                Alert.alert('Quitter ce voyage ?', undefined, [
                  { text: 'Non', style: 'cancel' },
                  {
                    text: 'Quitter',
                    style: 'destructive',
                    onPress: () => leaveTrip(trip.id).then(() => navigation.navigate('Trips')).catch(() => Alert.alert('Impossible de quitter pendant la cagnotte')),
                  },
                ])
              }
            >
              <Text style={[styles.small, { fontWeight: '700' }]}>Quitter le voyage</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}

      {tab === 'sejour' && (
        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 + insets.bottom }}>
          <TripStayView stay={stay} isOrganizer={isOrganizer} />
        </ScrollView>
      )}

      {tab === 'chat' && (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <FlatList
          ref={list}
          data={rows}
          keyExtractor={(r) => r.key}
          contentContainerStyle={{ padding: 12, gap: 6 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          ListHeaderComponent={
            trip.status === 'planning' ? (
              <TouchableOpacity style={styles.searchCard} onPress={() => setTab('selection')}>
                <View style={styles.searchIcon}>
                  <Text style={{ fontSize: 20 }}>🏡</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.searchTitle}>
                    {trip.chosen_property_id ? 'Le choix est fait : voir et payer' : 'Choisir ensemble le logement et la voiture'}
                  </Text>
                  <Text style={styles.small}>Proposez, votez, puis chacun paie sa part.</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
              </TouchableOpacity>
            ) : undefined
          }
          renderItem={({ item }) => {
            if (item.type === 'day') return <Text style={styles.day}>{item.label}</Text>;
            const m = item.m;
            if (m.kind === 'system')
              return (
                <View style={styles.system}>
                  <Text style={styles.systemText}>
                    {m.body} · {hour(m.created_at)}
                  </Text>
                </View>
              );
            const mine = m.sender_id === user?.id;
            const who = m.sender_id ? names.get(m.sender_id) : undefined;
            return (
              <View style={{ flexDirection: 'row', justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end', gap: 6 }}>
                {!mine && who && <Avatar m={who} size={26} />}
                <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                  {!mine && <Text style={[styles.sender, { color: who ? colorOf(who.user_id) : '#64748b' }]}>{who?.first_name ?? 'Membre'}</Text>}
                  <Text style={styles.body}>{m.body}</Text>
                  <Text style={styles.time}>{hour(m.created_at)}</Text>
                </View>
              </View>
            );
          }}
        />
        <View style={[styles.composer, { paddingBottom: 10 + insets.bottom }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Écrire au groupe…"
            multiline
            maxLength={2000}
            style={styles.input}
          />
          <TouchableOpacity onPress={send} disabled={!draft.trim() || sending} style={[styles.sendBtn, (!draft.trim() || sending) && { opacity: 0.4 }]}>
            {sending ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send" size={18} color="#fff" />}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
      )}

      {editing && <EditTripModal trip={trip} visible={editing} onClose={() => setEditing(false)} onSaved={refreshTrip} />}

      <Modal visible={invite && !!trip.code} transparent animationType="slide" onRequestClose={() => setInvite(false)}>
        <TouchableOpacity activeOpacity={1} style={styles.sheetBg} onPress={() => setInvite(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
            <Text style={styles.small}>Inviter dans « {trip.name} »</Text>
            <Text style={styles.bigCode}>{(trip.code ?? '').split('').join(' ')}</Text>
            <Text style={[styles.small, { fontSize: 14, lineHeight: 20, marginTop: 6 }]}>
              Vos amis ouvrent le lien ou tapent ce code dans AkwaHome, créent leur compte et arrivent dans le voyage.
            </Text>
            <TouchableOpacity
              style={[styles.sheetBtn, { backgroundColor: '#25D366', borderColor: '#25D366', marginTop: 18 }]}
              onPress={() => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(inviteText)}`)}
            >
              <Ionicons name="logo-whatsapp" size={20} color="#fff" />
              <Text style={[styles.sheetBtnText, { color: '#fff' }]}>Inviter sur WhatsApp</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.sheetBtn, { marginTop: 10 }]} onPress={() => Share.share({ message: inviteText })}>
              <Ionicons name="share-outline" size={20} color="#0f172a" />
              <Text style={styles.sheetBtnText}>Partager autrement</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setInvite(false)} style={{ alignSelf: 'center', marginTop: 14 }}>
              <Text style={styles.link}>Fermer</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F5F0' },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#fff',
  },
  title: { fontSize: 17, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b' },
  link: { fontSize: 14, fontWeight: '700', color: '#475569' },
  inviteBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: GREEN, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  inviteText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  membersBar: { flexGrow: 0, backgroundColor: '#fff', paddingBottom: 8 },
  memberChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#f1f5f9', borderRadius: 14, paddingLeft: 2, paddingRight: 10, paddingVertical: 2 },
  memberName: { fontSize: 12, fontWeight: '600', color: '#1e293b' },
  searchCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: '#e2e8f0',
  },
  searchIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(46,125,50,0.1)', alignItems: 'center', justifyContent: 'center' },
  searchTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  day: { textAlign: 'center', fontSize: 12, color: '#64748b', marginVertical: 6 },
  system: { alignSelf: 'center', backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  systemText: { fontSize: 12, color: '#475569' },
  bubble: { maxWidth: '78%', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  mine: { backgroundColor: '#DCF5D9', borderBottomRightRadius: 4 },
  theirs: { backgroundColor: '#fff', borderBottomLeftRadius: 4 },
  sender: { fontSize: 12, fontWeight: '700', marginBottom: 1 },
  body: { fontSize: 15, color: '#0f172a', lineHeight: 20 },
  time: { fontSize: 10, color: '#64748b', alignSelf: 'flex-end', marginTop: 2 },
  composer: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 10, paddingTop: 10, backgroundColor: '#fff',
    borderTopWidth: 1, borderTopColor: '#e2e8f0',
  },
  input: {
    flex: 1, maxHeight: 120, minHeight: 42, backgroundColor: '#f8fafc', borderRadius: 21, borderWidth: 1, borderColor: '#e2e8f0',
    paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, fontSize: 15, color: '#0f172a',
  },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22 },
  bigCode: { fontSize: 48, fontWeight: '800', color: '#0f172a', letterSpacing: 4, marginTop: 4 },
  sheetBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#cbd5e1',
    borderRadius: 14, paddingVertical: 14,
  },
  sheetBtnText: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  tabs: { flexDirection: 'row', backgroundColor: '#fff', paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  tab: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: GREEN },
  tabText: { fontSize: 14, fontWeight: '700', color: '#64748b' },
  editLabel: { fontSize: 12, fontWeight: '700', color: '#64748b', marginTop: 12, marginBottom: 4 },
  editInput: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: '#0f172a' },
});
