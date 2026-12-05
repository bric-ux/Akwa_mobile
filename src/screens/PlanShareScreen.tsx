import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  ImageBackground,
  Linking,
  Modal,
  ScrollView,
  Share,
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
import { useVehicleBookings } from '../hooks/useVehicleBookings';
import { getWebAppOrigin } from '../utils/shareListingLink';
import { loadSharedPlan, type SharedPlan } from '../services/planBuilder';
import { getTripInvite, joinTrip, tripDates, type TripInvite } from '../services/trips';

const GREEN = '#2E7D32';
const MIN_SHARE = 5000;
const { width: SCREEN_W } = Dimensions.get('window');
const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
const frDate = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

export function planShareMessage(p: { code: string; city: string | null; checkIn: string; checkOut: string; total: number; guests: number }) {
  const each = p.guests > 1 ? `, soit ${fcfa(Math.ceil(p.total / p.guests))} chacun` : '';
  return `On part${p.city ? ` à ${p.city}` : ''} du ${frDate(p.checkIn)} au ${frDate(p.checkOut)} ? Logement + voiture avec chauffeur : ${fcfa(
    p.total,
  )}${each}.\nCode du Plan : ${p.code}\n👉 ${getWebAppOrigin()}/plan/${p.code}`;
}

/** Fenêtre « Au groupe » : le code en grand, WhatsApp, partager ailleurs. */
export function PlanShareSheet({ code, message, onClose, onOpen }: { code: string; message: string; onClose: () => void; onOpen?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity activeOpacity={1} style={styles.sheetBg} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
          <Text style={styles.muted}>Code du Plan</Text>
          <Text style={styles.bigCode}>{code.split('').join(' ')}</Text>
          <Text style={[styles.muted, { marginTop: 8, lineHeight: 19 }]}>
            Vos amis ouvrent le lien, ou tapent ce code dans l'appli ou sur akwahome.com/plan, pour voir le Plan et payer leur part.
          </Text>
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: '#25D366', borderColor: '#25D366', marginTop: 18 }]}
            onPress={() => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`)}
          >
            <Ionicons name="logo-whatsapp" size={20} color="#fff" />
            <Text style={[styles.btnText, { color: '#fff' }]}>Envoyer sur WhatsApp</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.btn, { marginTop: 10 }]} onPress={() => Share.share({ message })}>
            <Ionicons name="share-outline" size={20} color="#0f172a" />
            <Text style={styles.btnText}>Partager autrement</Text>
          </TouchableOpacity>
          {onOpen && (
            <TouchableOpacity onPress={onOpen} style={{ alignSelf: 'center', marginTop: 14 }}>
              <Text style={styles.link}>Voir la page du Plan</Text>
            </TouchableOpacity>
          )}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

/** Saisie d'un code à 4 chiffres. */
export function PlanCodeInput({ onCode, autoFocus = true }: { onCode: (code: string) => void; autoFocus?: boolean }) {
  const [value, setValue] = useState('');
  const input = useRef<any>(null);
  return (
    <View>
      <TouchableOpacity activeOpacity={1} onPress={() => input.current?.focus()} style={{ flexDirection: 'row', gap: 10, justifyContent: 'center' }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={[styles.digit, value.length === i && styles.digitOn]}>
            <Text style={styles.digitText}>{value[i] ?? ''}</Text>
          </View>
        ))}
      </TouchableOpacity>
      <TextInput
        ref={input}
        value={value}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        maxLength={4}
        onChangeText={(t) => {
          const v = t.replace(/\D/g, '').slice(0, 4);
          setValue(v);
          if (v.length === 4) onCode(v);
        }}
        style={{ position: 'absolute', opacity: 0, width: 1, height: 1 }}
      />
    </View>
  );
}

/** Plan partagé : ouvert par son code (lien /plan/1234 ou saisie). */
export default function PlanShareScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { createBooking: quoteVehicle } = useVehicleBookings();
  const code: string | undefined = route.params?.code;
  const [plan, setPlan] = useState<SharedPlan | null | undefined>(code ? undefined : null);
  const [gallery, setGallery] = useState<{ title: string; photos: string[] } | null>(null);
  const [share, setShare] = useState(false);
  const [invite, setInvite] = useState<TripInvite | null>(null);
  const [joining, setJoining] = useState(false);

  const join = async () => {
    if (!code) return;
    if (!user) {
      navigation.navigate('Auth', { returnTo: 'PlanShare', returnParams: { code, join: true } });
      return;
    }
    setJoining(true);
    try {
      const tripId = await joinTrip(code);
      navigation.replace('Trip', { id: tripId });
    } catch {
      setJoining(false);
    }
  };

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    setPlan(undefined);
    setInvite(null);
    // Le code peut être un voyage de groupe (invitation) ou un Plan partagé.
    getTripInvite(code)
      .then(async (inv) => {
        if (cancelled) return;
        if (inv) {
          setInvite(inv);
          setPlan(undefined);
          if (user && route.params?.join && !inv.is_member) join();
          return;
        }
        const p = await loadSharedPlan(code, user?.id ?? '00000000-0000-0000-0000-000000000000', quoteVehicle as never);
        if (!cancelled) setPlan(p);
      })
      .catch(() => !cancelled && setPlan(null));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, user?.id]);

  const header = (
    <View style={styles.topBar}>
      <TouchableOpacity onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'))} hitSlop={12}>
        <Ionicons name="chevron-back" size={26} color="#0f172a" />
      </TouchableOpacity>
      <Text style={styles.topTitle}>{code ? `Plan ${code}` : 'Code de Plan'}</Text>
      <View style={{ width: 26 }} />
    </View>
  );

  if (invite) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <ScrollView contentContainerStyle={{ padding: 18 }}>
          <ImageBackground source={require('../../assets/images/plan-plage-assinie.jpg')} style={{ height: 220, justifyContent: 'flex-end' }} imageStyle={{ borderRadius: 22 }}>
            <View style={{ padding: 16, backgroundColor: 'rgba(0,0,0,0.5)', borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }}>
              <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>{invite.organizer_name} vous invite</Text>
              <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800' }}>{invite.name}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.88)', fontSize: 13, marginTop: 2 }}>
                {[invite.place_name, tripDates(invite), `${invite.member_count} déjà dedans`].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </ImageBackground>
          <View style={{ gap: 12, marginTop: 20 }}>
            <Text style={styles.line}>💬  On discute et on choisit ensemble, dans AkwaHome.</Text>
            <Text style={styles.line}>🏡  Le logement et la voiture avec chauffeur, aux vrais prix.</Text>
            <Text style={styles.line}>💳  Chacun paie sa part, par Wave ou par carte.</Text>
          </View>
          <TouchableOpacity
            style={[styles.cta, { marginTop: 28 }, joining && { opacity: 0.6 }]}
            disabled={joining}
            onPress={() => (invite.is_member ? navigation.replace('Trip', { id: invite.id }) : join())}
          >
            {joining ? <ActivityIndicator color="#fff" /> : <Text style={styles.ctaText}>{invite.is_member ? 'Ouvrir le voyage' : 'Rejoindre le voyage'}</Text>}
          </TouchableOpacity>
          {!user && <Text style={[styles.muted, { textAlign: 'center', marginTop: 8 }]}>Vous créerez votre compte AkwaHome en un instant.</Text>}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (!code || plan === null) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <View style={{ padding: 24, alignItems: 'center' }}>
          <Text style={styles.h1}>{code ? `Aucun Plan avec le code ${code}` : 'Vous avez un code de Plan ?'}</Text>
          <Text style={[styles.muted, { textAlign: 'center', marginTop: 8, marginBottom: 24 }]}>
            {code ? 'Vérifiez les 4 chiffres, ou le Plan a peut-être expiré.' : 'Entrez les 4 chiffres reçus dans le groupe pour voir le Plan et payer votre part.'}
          </Text>
          <PlanCodeInput onCode={(c) => navigation.setParams({ code: c })} />
          <TouchableOpacity onPress={() => navigation.navigate('PlanBuilder')} style={{ marginTop: 32 }}>
            <Text style={styles.link}>Pas de code ? Montez votre Plan</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (plan === undefined) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <View style={{ padding: 40, alignItems: 'center', gap: 10 }}>
          <ActivityIndicator color={GREEN} />
          <Text style={styles.muted}>Ouverture du Plan {code}…</Text>
        </View>
      </SafeAreaView>
    );
  }

  const { stay, car } = plan;
  const total = (stay?.total ?? 0) + (car?.quote.totalPrice ?? 0);
  const each = Math.ceil(total / plan.guests);
  const canShare = plan.guests >= 2 && total >= 2 * MIN_SHARE;
  const potOpen = !!plan.groupCode && plan.groupStatus === 'collecting';
  const potDone = !!plan.groupCode && ['complete', 'booking', 'booked'].includes(plan.groupStatus ?? '');

  const pay = (mode: 'solo' | 'group') => {
    if (!stay) return;
    const params = {
      propertyId: stay.id,
      checkIn: plan.checkIn,
      checkOut: plan.checkOut,
      adults: plan.guests,
      children: 0,
      babies: 0,
      openBookingModal: true,
      planVehicleId: car?.id,
      planShares: mode === 'group' ? plan.guests : undefined,
      planShareCode: plan.code,
    };
    if (!user) navigation.navigate('Auth', { returnTo: 'PropertyDetails', returnParams: params });
    else navigation.navigate('PropertyDetails', params);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {header}
      <ScrollView contentContainerStyle={{ paddingBottom: 150 }}>
        <View style={{ paddingHorizontal: 18 }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>Plan {plan.code}</Text>
            </View>
            {potOpen && (
              <View style={[styles.badge, { backgroundColor: '#fef3c7' }]}>
                <Text style={[styles.badgeText, { color: '#78350f', letterSpacing: 0 }]}>Cagnotte en cours</Text>
              </View>
            )}
            {potDone && (
              <View style={[styles.badge, { backgroundColor: '#dcfce7' }]}>
                <Text style={[styles.badgeText, { color: '#14532d', letterSpacing: 0 }]}>Réservé</Text>
              </View>
            )}
          </View>
          <Text style={[styles.h1, { marginTop: 10 }]}>{plan.cityName ? `On part à ${plan.cityName}` : 'Notre Plan'}</Text>
          <Text style={styles.muted}>
            Du {frDate(plan.checkIn)} au {frDate(plan.checkOut)} · {plan.guests} personne{plan.guests > 1 ? 's' : ''}
          </Text>
        </View>

        {!stay ? (
          <View style={styles.warn}>
            <Text style={styles.warnTitle}>Ce logement n'est plus libre à ces dates.</Text>
            <Text style={[styles.muted, { color: '#78350f', marginTop: 4 }]}>Montez un autre Plan pour les mêmes dates.</Text>
            <TouchableOpacity style={[styles.cta, { marginTop: 12 }]} onPress={() => navigation.navigate('PlanBuilder')}>
              <Text style={styles.ctaText}>Trouver un autre logement</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ marginTop: 16 }}>
              {stay.photos.map((ph, i) => (
                <TouchableOpacity key={ph + i} activeOpacity={0.9} onPress={() => setGallery({ title: stay.title, photos: stay.photos })}>
                  <Image source={{ uri: ph }} style={{ width: SCREEN_W, height: 260 }} />
                </TouchableOpacity>
              ))}
            </ScrollView>
            <Text style={[styles.muted, { textAlign: 'center', marginTop: 6 }]}>
              {stay.photos.length} photos · glissez ou touchez pour agrandir
            </Text>

            <View style={styles.block}>
              <Text style={styles.kicker}>LE LOGEMENT</Text>
              <View style={styles.rowBetween}>
                <Text style={[styles.h2, { flex: 1 }]}>{stay.title}</Text>
                <Text style={styles.price}>{fcfa(stay.total)}</Text>
              </View>
              <Text style={styles.muted}>
                {[stay.locationLabel, stay.bedrooms ? `${stay.bedrooms} ch.` : null, `jusqu'à ${stay.maxGuests}`, stay.rating ? `★ ${Number(stay.rating).toFixed(1)}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>

            {car ? (
              <View style={styles.block}>
                <Text style={styles.kicker}>LA VOITURE AVEC CHAUFFEUR</Text>
                <View style={styles.rowBetween}>
                  <Text style={[styles.h2, { flex: 1 }]}>{car.title}</Text>
                  <Text style={styles.price}>{fcfa(car.quote.totalPrice)}</Text>
                </View>
                <Text style={styles.muted}>{car.seats ? `${car.seats} places · ` : ''}Elle vous attend le jour de l'arrivée à 10 h.</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 10 }}>
                  {car.photos.map((ph, i) => (
                    <TouchableOpacity key={ph + i} onPress={() => setGallery({ title: `${car.title} avec chauffeur`, photos: car.photos })}>
                      <Image source={{ uri: ph }} style={styles.carPhoto} />
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ) : plan.vehicleId ? (
              <Text style={[styles.muted, { margin: 18 }]}>La voiture choisie n'est plus libre : le Plan continue avec le logement seul.</Text>
            ) : null}

            <View style={styles.account}>
              <View style={styles.rowBetween}>
                <Text style={styles.line}>Logement, {stay.nights} nuit{stay.nights > 1 ? 's' : ''}</Text>
                <Text style={styles.line}>{fcfa(stay.total)}</Text>
              </View>
              {car && (
                <View style={styles.rowBetween}>
                  <Text style={styles.line}>Voiture avec chauffeur</Text>
                  <Text style={styles.line}>{fcfa(car.quote.totalPrice)}</Text>
                </View>
              )}
              <View style={[styles.rowBetween, styles.totalRow]}>
                <Text style={styles.total}>Total</Text>
                <Text style={styles.total}>{fcfa(total)}</Text>
              </View>
              {plan.guests > 1 && (
                <Text style={styles.line}>
                  soit <Text style={{ fontWeight: '800', color: '#0f172a' }}>{fcfa(each)}</Text> par personne, à {plan.guests}
                </Text>
              )}
              <Text style={[styles.muted, { fontSize: 12, marginTop: 8 }]}>
                Prix du jour, frais compris. Si l'hôte ou le propriétaire de la voiture refuse, chacun est remboursé.
              </Text>
            </View>
          </>
        )}
      </ScrollView>

      {stay && (
        <View style={[styles.bar, { paddingBottom: 12 + insets.bottom }]}>
          {potOpen ? (
            <TouchableOpacity style={styles.cta} onPress={() => navigation.navigate('GroupPayment', { code: plan.groupCode })}>
              <Text style={styles.ctaText}>Payer ma part</Text>
              <Ionicons name="arrow-forward" size={20} color="#fff" />
            </TouchableOpacity>
          ) : potDone ? (
            <TouchableOpacity style={[styles.cta, { backgroundColor: '#0f172a' }]} onPress={() => navigation.navigate('GroupPayment', { code: plan.groupCode })}>
              <Text style={styles.ctaText}>C'est réservé · voir le détail</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={[styles.barBtn, { borderColor: '#25D366', flex: 0.8 }]} onPress={() => setShare(true)}>
                <Text style={[styles.barBtnText, { color: '#128C7E' }]}>Partager</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.barBtn} onPress={() => pay('solo')}>
                <Text style={styles.barBtnText}>Je paie tout</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={!canShare}
                style={[styles.barBtn, { backgroundColor: GREEN, borderColor: GREEN, flex: 1.2 }, !canShare && { opacity: 0.4 }]}
                onPress={() => pay('group')}
              >
                <Text style={[styles.barBtnText, { color: '#fff' }]}>On partage à {plan.guests}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {share && (
        <PlanShareSheet
          code={plan.code}
          message={planShareMessage({ code: plan.code, city: plan.cityName, checkIn: plan.checkIn, checkOut: plan.checkOut, total, guests: plan.guests })}
          onClose={() => setShare(false)}
        />
      )}

      <Modal visible={!!gallery} animationType="fade" onRequestClose={() => setGallery(null)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <TouchableOpacity style={{ position: 'absolute', right: 16, top: insets.top + 10, zIndex: 2 }} onPress={() => setGallery(null)} hitSlop={12}>
            <Ionicons name="close" size={30} color="#fff" />
          </TouchableOpacity>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
            {(gallery?.photos ?? []).map((ph, i) => (
              <Image key={ph + i} source={{ uri: ph }} style={{ width: SCREEN_W, height: '100%' }} resizeMode="contain" />
            ))}
          </ScrollView>
          <Text style={{ color: '#fff', textAlign: 'center', paddingTop: 10, paddingBottom: insets.bottom + 16 }}>
            {gallery?.title} · {gallery?.photos.length ?? 0} photos
          </Text>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  topTitle: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  h1: { fontSize: 26, fontWeight: '800', color: '#0f172a', textAlign: 'left' },
  h2: { fontSize: 18, fontWeight: '700', color: '#0f172a' },
  muted: { fontSize: 14, color: '#64748b' },
  link: { fontSize: 14, fontWeight: '700', color: '#0f172a', textDecorationLine: 'underline' },
  kicker: { fontSize: 11, fontWeight: '700', color: '#64748b', letterSpacing: 0.6, marginBottom: 4 },
  badge: { backgroundColor: '#0f172a', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
  badgeText: { color: '#fff', fontWeight: '800', letterSpacing: 2, fontSize: 13 },
  block: { paddingHorizontal: 18, paddingTop: 18, marginTop: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  price: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  carPhoto: { width: 220, height: 150, borderRadius: 12, backgroundColor: '#f1f5f9' },
  account: { margin: 18, backgroundColor: '#F7F5F0', borderRadius: 18, padding: 16, gap: 6 },
  line: { fontSize: 14, color: '#475569' },
  totalRow: { borderTopWidth: 1, borderTopColor: '#cbd5e1', paddingTop: 8, marginTop: 4 },
  total: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  warn: { margin: 18, padding: 16, borderRadius: 16, backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fcd34d' },
  warnTitle: { fontWeight: '700', color: '#78350f', fontSize: 15 },
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', paddingHorizontal: 14, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: '#e2e8f0', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, elevation: 12,
  },
  barBtn: { flex: 1, borderWidth: 1, borderColor: '#0f172a', borderRadius: 12, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  barBtnText: { fontSize: 13, fontWeight: '700', color: '#0f172a', textAlign: 'center' },
  cta: {
    backgroundColor: GREEN, borderRadius: 14, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  ctaText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22 },
  bigCode: { fontSize: 48, fontWeight: '800', color: '#0f172a', letterSpacing: 4, marginTop: 4 },
  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#cbd5e1',
    borderRadius: 14, paddingVertical: 14,
  },
  btnText: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  digit: { width: 56, height: 64, borderRadius: 14, borderWidth: 2, borderColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  digitOn: { borderColor: GREEN },
  digitText: { fontSize: 28, fontWeight: '800', color: '#0f172a' },
});
