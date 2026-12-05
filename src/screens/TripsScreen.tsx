import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ImageBackground,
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
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import DateGuestsSelector from '../components/DateGuestsSelector';
import DestinationSearchModal, { type DestinationSuggestion } from '../components/DestinationSearchModal';
import { useAuth } from '../services/AuthContext';
import { resolvePlanPlace } from '../services/planBuilder';
import { addTripItem, createTrip, listMyTrips, tripDates, type TripSummary } from '../services/trips';
import { PlanCodeInput } from './PlanShareScreen';

const GREEN = '#2E7D32';
const ago = (iso: string) => {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 60000;
  if (diff < 1) return "à l'instant";
  if (diff < 60) return `il y a ${Math.round(diff)} min`;
  if (diff < 60 * 24) return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

type Prefill = { cityId?: string; placeName?: string; checkIn?: string; checkOut?: string; guests?: number; budget?: number };

function CreateTripForm({
  prefill,
  onCancel,
  listing,
}: {
  prefill?: Prefill;
  onCancel?: () => void;
  /** Voyage créé depuis une fiche : l'annonce entre dans la sélection. */
  listing?: { propertyId?: string; vehicleId?: string };
}) {
  const navigation = useNavigation<any>();
  const [name, setName] = useState('');
  const [placeId, setPlaceId] = useState<string | null>(prefill?.cityId ?? null);
  const [placeName, setPlaceName] = useState(prefill?.placeName ?? '');
  const [placeOpen, setPlaceOpen] = useState(false);
  const [checkIn, setCheckIn] = useState<string | undefined>(prefill?.checkIn);
  const [checkOut, setCheckOut] = useState<string | undefined>(prefill?.checkOut);
  const [adults, setAdults] = useState(prefill?.guests ?? 4);
  const [kids, setKids] = useState(0);
  const [babies, setBabies] = useState(0);
  const [budgetText, setBudgetText] = useState(prefill?.budget ? String(prefill.budget) : '');
  const [saving, setSaving] = useState(false);
  const budget = Number(budgetText.replace(/\D/g, '')) || 0;
  const suggested = placeName ? `Week-end à ${placeName}` : 'Voyage entre amis';
  const finalName = (name || suggested).trim();

  const pickPlace = async (s: DestinationSuggestion) => {
    setPlaceOpen(false);
    setPlaceName(s.text.split(',')[0]);
    const r = await resolvePlanPlace(s);
    setPlaceId(r?.id ?? null);
    if (r) setPlaceName(r.name);
  };

  const submit = async () => {
    if (!finalName) return;
    setSaving(true);
    try {
      const t = await createTrip({
        name: finalName,
        locationId: placeId,
        placeName: placeName || null,
        checkIn: checkIn ?? null,
        checkOut: checkOut ?? null,
        guests: adults + kids || null,
        budget: budget || null,
      });
      if (listing?.propertyId || listing?.vehicleId) {
        await addTripItem(t.id, listing.propertyId ?? null, listing.vehicleId ?? null).catch(() => 0);
      }
      navigation.replace('Trip', { id: t.id, invite: true });
    } catch {
      Alert.alert('Création impossible', 'Réessayez dans un instant.');
      setSaving(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text style={styles.formTitle}>Nouveau voyage</Text>
      <Text style={styles.muted}>Seul le nom est obligatoire : le reste peut se décider ensemble.</Text>
      <View style={styles.field}>
        <Text style={styles.label}>NOM DU VOYAGE</Text>
        <TextInput value={name} onChangeText={setName} placeholder={suggested || 'Week-end entre amis'} maxLength={80} style={styles.input} />
      </View>
      <TouchableOpacity style={styles.field} onPress={() => setPlaceOpen(true)}>
        <Text style={styles.label}>OÙ ?</Text>
        <Text style={[styles.input, !placeName && { color: '#94a3b8', fontWeight: '400' }]}>{placeName || 'Ville, commune ou quartier'}</Text>
      </TouchableOpacity>
      <View style={{ marginTop: 10 }}>
        <DateGuestsSelector
          embedded
          checkIn={checkIn}
          checkOut={checkOut}
          adults={adults}
          children={kids}
          babies={babies}
          onDateGuestsChange={(d, g) => {
            setCheckIn(d.checkIn);
            setCheckOut(d.checkOut);
            setAdults(g.adults);
            setKids(g.children);
            setBabies(g.babies);
          }}
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>BUDGET TOTAL (FCFA)</Text>
        <TextInput
          value={budget ? budget.toLocaleString('fr-FR') : ''}
          onChangeText={setBudgetText}
          keyboardType="number-pad"
          placeholder="À décider"
          style={styles.input}
        />
      </View>
      <TouchableOpacity onPress={submit} disabled={saving || !finalName} style={[styles.cta, (saving || !finalName) && { opacity: 0.5 }]}>
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.ctaText}>Créer et inviter</Text>}
        {!saving && <Ionicons name="arrow-forward" size={20} color="#fff" />}
      </TouchableOpacity>
      {onCancel && (
        <TouchableOpacity onPress={onCancel} style={{ alignSelf: 'center', marginTop: 12 }}>
          <Text style={styles.link}>Annuler</Text>
        </TouchableOpacity>
      )}
      <DestinationSearchModal visible={placeOpen} initialQuery={placeName} onClose={() => setPlaceOpen(false)} onSelect={pickPlace} />
    </View>
  );
}

/** Mes voyages de groupe : liste, création, rejoindre par code. */
export default function TripsScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user } = useAuth();
  const prefill: Prefill | undefined = route.params?.prefill;
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [creating, setCreating] = useState(!!route.params?.create);
  const [codeOpen, setCodeOpen] = useState(false);
  const listing =
    route.params?.propertyId || route.params?.vehicleId
      ? { propertyId: route.params?.propertyId as string | undefined, vehicleId: route.params?.vehicleId as string | undefined }
      : undefined;
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setTrips(await listMyTrips().catch(() => []));
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (user) load();
    }, [user?.id, load]), // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!user) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={{ padding: 24, alignItems: 'center', gap: 12 }}>
          <Text style={styles.h1}>Voyages de groupe</Text>
          <Text style={[styles.muted, { textAlign: 'center' }]}>Connectez-vous pour créer ou rejoindre un voyage.</Text>
          <TouchableOpacity style={[styles.cta, { alignSelf: 'stretch' }]} onPress={() => navigation.navigate('Auth', { returnTo: 'Trips' })}>
            <Text style={styles.ctaText}>Se connecter</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const empty = trips !== null && trips.length === 0;
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12}>
          <Ionicons name="chevron-back" size={26} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.topTitle}>Voyages de groupe</Text>
        {!creating && !empty ? (
          <TouchableOpacity onPress={() => setCreating(true)} hitSlop={12}>
            <Ionicons name="add-circle" size={28} color={GREEN} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 28 }} />
        )}
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        {trips === null ? (
          <ActivityIndicator color={GREEN} style={{ marginTop: 40 }} />
        ) : (
          <>
            {empty && !creating && (
              <ImageBackground source={require('../../assets/images/plan-plage-assinie.jpg')} style={styles.hero} imageStyle={{ borderRadius: 20 }}>
                <View style={styles.heroPanel}>
                  <Text style={styles.heroTitle}>Partez à plusieurs, sans le casse-tête.</Text>
                  <Text style={styles.heroSub}>Invitez vos amis, choisissez ensemble, chacun paie sa part.</Text>
                </View>
              </ImageBackground>
            )}
            {(creating || empty) && <CreateTripForm prefill={prefill} listing={listing} onCancel={trips.length ? () => setCreating(false) : undefined} />}

            {trips.map((t) => (
              <TouchableOpacity key={t.id} style={styles.row} onPress={() => navigation.navigate('Trip', { id: t.id })}>
                <View style={styles.rowIcon}>
                  <Text style={{ fontSize: 22 }}>🌴</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {t.name}
                    </Text>
                    <Text style={styles.small}>{ago(t.last_message_at)}</Text>
                  </View>
                  <Text style={styles.small} numberOfLines={1}>
                    {[t.place_name, tripDates(t), `${t.member_count} membre${t.member_count > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
                  </Text>
                  <Text style={[styles.rowMsg, t.unread > 0 && { fontWeight: '700', color: '#0f172a' }]} numberOfLines={1}>
                    {t.last_message}
                  </Text>
                </View>
                {t.unread > 0 && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{t.unread}</Text>
                  </View>
                )}
              </TouchableOpacity>
            ))}

            {/* Le code ne sert qu'à rejoindre un voyage où l'on n'est pas encore. */}
            {codeOpen ? (
              <View style={styles.codeBox}>
                <Text style={styles.rowTitle}>Rejoindre un voyage</Text>
                <Text style={[styles.muted, { marginBottom: 14 }]}>Entrez le code à 4 chiffres reçu dans l'invitation.</Text>
                <PlanCodeInput autoFocus onCode={(c) => navigation.navigate('PlanShare', { code: c })} />
              </View>
            ) : (
              <TouchableOpacity onPress={() => setCodeOpen(true)} style={{ alignSelf: 'center', marginTop: 24, padding: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: '#475569', textDecorationLine: 'underline' }}>On vous a invité ? J'ai un code</Text>
              </TouchableOpacity>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  topTitle: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  h1: { fontSize: 24, fontWeight: '800', color: '#0f172a' },
  muted: { fontSize: 14, color: '#64748b', lineHeight: 20 },
  small: { fontSize: 12, color: '#64748b' },
  link: { fontSize: 14, fontWeight: '700', color: '#475569' },
  hero: { height: 200, justifyContent: 'flex-end', marginBottom: 14 },
  heroPanel: { padding: 16, backgroundColor: 'rgba(0,0,0,0.5)', borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  heroTitle: { color: '#fff', fontSize: 20, fontWeight: '800' },
  heroSub: { color: 'rgba(255,255,255,0.88)', fontSize: 14, marginTop: 4 },
  form: {
    backgroundColor: '#fff', borderRadius: 20, padding: 16, marginBottom: 16,
    shadowColor: '#0f172a', shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 4,
  },
  formTitle: { fontSize: 20, fontWeight: '800', color: '#0f172a' },
  field: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, marginTop: 10 },
  label: { fontSize: 11, fontWeight: '700', color: '#64748b', letterSpacing: 0.5, marginBottom: 2 },
  input: { fontSize: 16, fontWeight: '600', color: '#0f172a', padding: 0 },
  cta: {
    marginTop: 16, backgroundColor: GREEN, borderRadius: 14, paddingVertical: 16, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 8,
  },
  ctaText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: '#e2e8f0',
  },
  rowIcon: { width: 50, height: 50, borderRadius: 16, backgroundColor: 'rgba(46,125,50,0.1)', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', flexShrink: 1 },
  rowMsg: { fontSize: 14, color: '#475569', marginTop: 2 },
  badge: { minWidth: 24, height: 24, borderRadius: 12, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  codeBox: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginTop: 16, borderWidth: 1, borderColor: '#e2e8f0' },
});
