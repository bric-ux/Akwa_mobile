import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  ImageBackground,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { AddToTripButton } from '../components/trips/AddToTripSheet';
import { addTripItem } from '../services/trips';
import { useAuth } from '../services/AuthContext';
import DateGuestsSelector from '../components/DateGuestsSelector';
import DestinationSearchModal, { type DestinationSuggestion } from '../components/DestinationSearchModal';
import { useVehicleBookings } from '../hooks/useVehicleBookings';
import { PlanShareSheet, planShareMessage } from './PlanShareScreen';
import {
  buildPlans,
  createPlanShare,
  listPlanCities,
  resolvePlanPlace,
  nightsBetween,
  type PlanCar,
  type PlanCity,
  type PlanStay,
  type ProposedPlan,
} from '../services/planBuilder';

const GREEN = '#2E7D32';
const MIN_SHARE = 5000;
const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const frDate = (s?: string) =>
  s ? new Date(`${s}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : '…';

function nextWeekend() {
  const d = new Date();
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
  const end = new Date(d);
  end.setDate(d.getDate() + 2);
  return { checkIn: iso(d), checkOut: iso(end) };
}

type Gallery = { title: string; photos: string[] } | null;
const { width: SCREEN_W } = Dimensions.get('window');

/** « Monte ton Plan » : on décrit son projet, l'appli propose logement + voiture, on choisit et on paie. */
export default function PlanBuilderScreen() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { createBooking: quoteVehicle } = useVehicleBookings();
  const weekend = useMemo(nextWeekend, []);

  const [cities, setCities] = useState<PlanCity[]>([]);
  const route = useRoute<any>();
  const pre = route.params ?? {};
  const [cityId, setCityId] = useState<string>(pre.cityId ?? '');
  const [placeName, setPlaceName] = useState<string>(pre.placeName ?? '');
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [checkIn, setCheckIn] = useState<string | undefined>(pre.checkIn ?? weekend.checkIn);
  const [checkOut, setCheckOut] = useState<string | undefined>(pre.checkOut ?? weekend.checkOut);
  const [adults, setAdults] = useState<number>(pre.guests ?? 4);
  const [kids, setKids] = useState(0);
  const [babies, setBabies] = useState(0);
  const [budgetText, setBudgetText] = useState(String(pre.budget ?? 400000));
  const [withCar, setWithCar] = useState(true);

  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState<{ people: number; budget: number; checkIn: string; checkOut: string } | null>(null);
  const [plans, setPlans] = useState<ProposedPlan[] | null>(null);
  const [stays, setStays] = useState<PlanStay[]>([]);
  const [cars, setCars] = useState<PlanCar[]>([]);
  const [cityName, setCityName] = useState('');
  const [carOverride, setCarOverride] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<{ stay: PlanStay; car: PlanCar | null } | null>(null);
  const [gallery, setGallery] = useState<Gallery>(null);
  const scrollRef = useRef<any>(null);
  const resultsY = useRef(0);

  useEffect(() => {
    listPlanCities().then(setCities);
  }, []);

  const people = adults + kids;
  const budget = Number(budgetText.replace(/\D/g, '')) || 0;
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const currentCity = placeName;
  const canSearch = !!cityId && nights >= 1 && people >= 1;

  const pickPlace = async (s: DestinationSuggestion) => {
    setPlaceOpen(false);
    setPlaceName(s.text.split(',')[0]);
    setPlaceError(null);
    const r = await resolvePlanPlace(s);
    if (r) {
      setCityId(r.id);
      setPlaceName(r.name);
    } else {
      setCityId('');
      setPlaceError("Ce lieu n'est pas encore sur AkwaHome : choisissez une ville, une commune ou un quartier de la liste.");
    }
  };

  const search = async () => {
    if (!cityId) {
      setPlaceError(placeError ?? 'Choisissez où vous allez.');
      return;
    }
    if (!canSearch || !checkIn || !checkOut) return;
    setLoading(true);
    setPlans(null);
    setSelected(null);
    setCarOverride({});
    setSearched({ people, budget, checkIn, checkOut });
    try {
      const r = await buildPlans({
        cityId,
        checkIn,
        checkOut,
        people,
        budget: budget || Number.MAX_SAFE_INTEGER,
        withCar,
        userId: user?.id ?? '00000000-0000-0000-0000-000000000000',
        quote: quoteVehicle as never,
      });
      setPlans(r.plans);
      setStays(r.stays);
      setCars(r.cars);
      setCityName(r.cityName ?? currentCity);
      setTimeout(() => scrollRef.current?.scrollTo({ y: resultsY.current - 10, animated: true }), 150);
    } catch {
      setPlans([]);
    } finally {
      setLoading(false);
    }
  };

  const carOf = (key: string, fallback: PlanCar | null) => {
    const o = carOverride[key];
    if (o === 'none') return null;
    return (o && cars.find((c) => c.id === o)) || fallback;
  };

  const selectedTotal = selected ? selected.stay.total + (selected.car?.quote.totalPrice ?? 0) : 0;
  const n = searched?.people ?? people;
  const perPerson = n > 0 ? Math.ceil(selectedTotal / n) : selectedTotal;
  const canShare = n >= 2 && selectedTotal >= 2 * MIN_SHARE;

  const pay = (mode: 'solo' | 'group') => {
    if (!selected || !searched) return;
    const params = {
      propertyId: selected.stay.id,
      checkIn: searched.checkIn,
      checkOut: searched.checkOut,
      adults: searched.people,
      children: 0,
      babies: 0,
      openBookingModal: true,
      planVehicleId: selected.car?.id,
      planShares: mode === 'group' ? searched.people : undefined,
    };
    if (!user) {
      navigation.navigate('Auth', { returnTo: 'PropertyDetails', returnParams: params });
      return;
    }
    navigation.navigate('PropertyDetails', params);
  };

  // Recherche lancée depuis un voyage de groupe : le Plan choisi y est proposé.
  const tripId: string | undefined = pre.tripId;
  const [proposing, setProposing] = useState(false);
  const proposeToTrip = async () => {
    if (!tripId || !selected) return;
    setProposing(true);
    try {
      const added = await addTripItem(tripId, selected.stay.id, selected.car?.id ?? null);
      Alert.alert(added ? 'Proposé au groupe' : 'Déjà dans la sélection', added ? 'Le groupe peut voter. Continuez à chercher ou revenez au voyage.' : undefined, [
        { text: 'Continuer', style: 'cancel' },
        { text: 'Voir le voyage', onPress: () => navigation.navigate('Trip', { id: tripId, tab: 'selection' }) },
      ]);
    } catch {
      Alert.alert('Ajout impossible', "Ce voyage n'accepte plus de propositions.");
    } finally {
      setProposing(false);
    }
  };

  // « Au groupe » : le Plan reçoit un code à 4 chiffres et sa propre page.
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const shareToGroup = async () => {
    if (!selected || !searched) return;
    setSharing(true);
    try {
      setShareCode(
        await createPlanShare({
          propertyId: selected.stay.id,
          vehicleId: selected.car?.id ?? null,
          checkIn: searched.checkIn,
          checkOut: searched.checkOut,
          guests: searched.people,
        }),
      );
    } catch {
      Alert.alert('Partage impossible', 'Réessayez dans un instant.');
    } finally {
      setSharing(false);
    }
  };

  const overBudget = searched?.budget && plans?.length ? Math.min(...plans.map((p) => p.total)) - searched.budget : 0;

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: selected ? 190 : 40 }} keyboardShouldPersistTaps="handled">
        {/* Le projet */}
        <ImageBackground source={require('../../assets/images/plan-plage-assinie.jpg')} style={styles.hero}>
          <View style={styles.heroShade} />
          <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
            <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={12} style={styles.backBtn}>
              <Ionicons name="chevron-back" size={22} color="#0f172a" />
            </TouchableOpacity>
          </View>
          <View style={styles.heroText}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.kicker}>Monte ton Plan</Text>
              <TouchableOpacity onPress={() => navigation.navigate('PlanShare', {})} style={styles.codeLink}>
                <Ionicons name="keypad-outline" size={13} color="#fff" />
                <Text style={styles.codeLinkText}>J'ai un code</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.heroTitle}>Dites-nous où, quand et votre budget.</Text>
            <Text style={styles.heroSub}>On vous propose le logement et la voiture avec chauffeur, prêts à réserver.</Text>
          </View>
        </ImageBackground>

        <View style={styles.formCard}>
          <TouchableOpacity onPress={() => setPlaceOpen(true)} activeOpacity={0.8} style={[styles.field, placeError && styles.fieldError]}>
            <Text style={styles.fieldLabel}>
              <Ionicons name="location-outline" size={12} /> OÙ ?
            </Text>
            <Text style={[styles.fieldValue, !placeName && styles.placeholder]} numberOfLines={1}>
              {placeName || 'Ville, commune ou quartier'}
            </Text>
          </TouchableOpacity>
          {placeError ? <Text style={styles.errorText}>{placeError}</Text> : null}
          {!cityId && cities.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingTop: 8 }}>
              {cities.slice(0, 6).map((c) => (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => {
                    setCityId(c.id);
                    setPlaceName(c.name);
                    setPlaceError(null);
                  }}
                  style={styles.ideaChip}
                >
                  <Text style={styles.ideaText}>{c.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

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

          <View style={[styles.field, { marginTop: 10 }]}>
            <Text style={styles.fieldLabel}>
              <Ionicons name="wallet-outline" size={12} /> BUDGET TOTAL
            </Text>
            <View style={styles.budgetBox}>
              <TextInput
                value={budget ? budget.toLocaleString('fr-FR') : ''}
                onChangeText={setBudgetText}
                keyboardType="number-pad"
                style={styles.budgetInput}
                placeholder="400 000"
              />
              <Text style={styles.budgetUnit}>FCFA</Text>
              <Ionicons name="pencil" size={15} color="#94a3b8" style={{ marginLeft: 'auto' }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
              {[200000, 400000, 800000, 1500000].map((b) => (
                <TouchableOpacity key={b} onPress={() => setBudgetText(String(b))} style={[styles.chip, budget === b && styles.chipOn]}>
                  <Text style={[styles.chipText, budget === b && styles.chipTextOn]}>{b >= 1000000 ? `${b / 1000000} M`.replace('.', ',') : `${b / 1000}k`}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={[styles.field, styles.carField]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>
                <Ionicons name="car-outline" size={12} /> VOITURE AVEC CHAUFFEUR
              </Text>
              <Text style={styles.small}>Elle vous attend à l'arrivée.</Text>
            </View>
            <View style={styles.segment}>
              {[
                { v: true, l: 'Avec' },
                { v: false, l: 'Sans' },
              ].map((o) => (
                <TouchableOpacity key={o.l} onPress={() => setWithCar(o.v)} style={[styles.segBtn, withCar === o.v && styles.segOn]}>
                  <Text style={[styles.segText, withCar === o.v && styles.segTextOn]}>{o.l}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <TouchableOpacity onPress={search} disabled={loading} activeOpacity={0.85} style={styles.primary}>
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text style={styles.primaryText}>Voir mes Plans</Text>
                <Ionicons name="arrow-forward" size={20} color="#fff" />
              </>
            )}
          </TouchableOpacity>
          {nights >= 1 && people > 0 ? (
            <Text style={[styles.small, { textAlign: 'center', marginTop: 8 }]}>
              {nights} nuit{nights > 1 ? 's' : ''} · {people} personne{people > 1 ? 's' : ''}
              {budget ? ` · ${fcfa(Math.round(budget / people))} par personne` : ''}
            </Text>
          ) : null}
        </View>

        {/* Propositions */}
        <View onLayout={(e) => (resultsY.current = e.nativeEvent.layout.y)}>
          {loading && (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={GREEN} />
              <Text style={styles.small}>On compare les logements libres et les voitures avec chauffeur…</Text>
            </View>
          )}

          {!loading && plans && plans.length === 0 && (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>Rien de libre à {cityName || currentCity} pour ces dates.</Text>
              <Text style={styles.small}>Essayez d'autres dates, une autre ville, ou moins de personnes par logement.</Text>
            </View>
          )}

          {!loading && plans && plans.length > 0 && searched && (
            <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
              <Text style={styles.resultsTitle}>
                {plans.length} Plan{plans.length > 1 ? 's' : ''} pour vous à {cityName}
              </Text>
              <Text style={styles.small}>Prix réels, frais compris.</Text>
              {!tripId && <TouchableOpacity
                style={styles.groupLink}
                onPress={() =>
                  navigation.navigate('Trips', {
                    create: true,
                    prefill: {
                      cityId,
                      placeName: cityName,
                      checkIn: searched.checkIn,
                      checkOut: searched.checkOut,
                      guests: searched.people,
                      budget: searched.budget || undefined,
                    },
                  })
                }
              >
                <Ionicons name="people" size={18} color="#fff" />
                <Text style={styles.groupLinkText}>Organiser ce voyage à plusieurs</Text>
              </TouchableOpacity>}
              {overBudget > 0 && (
                <View style={styles.warn}>
                  <Text style={styles.warnText}>
                    Votre budget est un peu juste : le Plan le moins cher revient à {fcfa(searched.budget + overBudget)}. Essayez une nuit de
                    moins, sans voiture, ou une autre ville.
                  </Text>
                </View>
              )}

              {plans.map((plan) => {
                const car = carOf(plan.key, plan.car);
                const total = plan.stay.total + (car?.quote.totalPrice ?? 0);
                const over = searched.budget ? total - searched.budget : 0;
                const chosen = selected?.stay.id === plan.stay.id && (selected?.car?.id ?? null) === (car?.id ?? null);
                return (
                  <View key={plan.key} style={[styles.card, chosen && styles.cardOn]}>
                    <TouchableOpacity activeOpacity={0.9} onPress={() => setGallery({ title: plan.stay.title, photos: plan.stay.photos })}>
                      {plan.stay.photos[0] ? (
                        <Image source={{ uri: plan.stay.photos[0] }} style={styles.cover} />
                      ) : (
                        <View style={[styles.cover, { backgroundColor: '#f1f5f9' }]} />
                      )}
                      <View style={styles.tag}>
                        <Text style={styles.tagText}>{plan.label}</Text>
                      </View>
                      <View style={styles.count}>
                        <Text style={styles.countText}>{plan.stay.photos.length} photos</Text>
                      </View>
                    </TouchableOpacity>
                    {car && (
                      <TouchableOpacity
                        style={styles.carThumb}
                        onPress={() => setGallery({ title: `${car.title} avec chauffeur`, photos: car.photos })}
                      >
                        {car.photos[0] ? <Image source={{ uri: car.photos[0] }} style={{ width: '100%', height: '100%' }} /> : null}
                      </TouchableOpacity>
                    )}

                    <View style={styles.cardBody}>
                      <Text style={[styles.small, { paddingRight: 110 }]}>{plan.hint}</Text>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {plan.stay.title}
                      </Text>
                      <Text style={styles.small}>
                        {plan.stay.nights} nuit{plan.stay.nights > 1 ? 's' : ''}
                        {plan.stay.bedrooms ? ` · ${plan.stay.bedrooms} ch.` : ''} · jusqu'à {plan.stay.maxGuests}
                        {plan.stay.rating ? ` · ★ ${Number(plan.stay.rating).toFixed(1)}` : ''}
                        {plan.stay.locationLabel ? ` · ${plan.stay.locationLabel}` : ''}
                      </Text>

                      {cars.length > 0 && (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingTop: 10 }}>
                          {cars.map((c) => (
                            <TouchableOpacity
                              key={c.id}
                              onPress={() => setCarOverride((o) => ({ ...o, [plan.key]: c.id }))}
                              style={[styles.carChip, car?.id === c.id && styles.chipOn]}
                            >
                              <Text style={[styles.carChipText, car?.id === c.id && styles.chipTextOn]} numberOfLines={1}>
                                {c.title} · {fcfa(c.quote.totalPrice)}
                              </Text>
                            </TouchableOpacity>
                          ))}
                          <TouchableOpacity
                            onPress={() => setCarOverride((o) => ({ ...o, [plan.key]: 'none' }))}
                            style={[styles.carChip, !car && styles.chipOn]}
                          >
                            <Text style={[styles.carChipText, !car && styles.chipTextOn]}>Sans voiture</Text>
                          </TouchableOpacity>
                        </ScrollView>
                      )}

                      <View style={styles.lines}>
                        <View style={styles.line}>
                          <Text style={styles.lineLabel}>Logement</Text>
                          <Text style={styles.lineLabel}>{fcfa(plan.stay.total)}</Text>
                        </View>
                        {car && (
                          <View style={styles.line}>
                            <Text style={styles.lineLabel}>Voiture avec chauffeur</Text>
                            <Text style={styles.lineLabel}>{fcfa(car.quote.totalPrice)}</Text>
                          </View>
                        )}
                        <View style={[styles.line, styles.totalLine]}>
                          <Text style={styles.total}>Total</Text>
                          <Text style={styles.total}>{fcfa(total)}</Text>
                        </View>
                      </View>
                      <Text style={styles.small}>
                        soit <Text style={{ fontWeight: '700', color: '#0f172a' }}>{fcfa(Math.ceil(total / searched.people))}</Text> par
                        personne
                      </Text>
                      {searched.budget ? (
                        <Text style={[styles.small, { color: over > 0 ? '#b45309' : GREEN, fontWeight: '600', marginTop: 2 }]}>
                          {over > 0 ? `${fcfa(over)} au-dessus de votre budget` : 'Dans votre budget'}
                        </Text>
                      ) : null}

                      <TouchableOpacity
                        onPress={() => setSelected({ stay: plan.stay, car })}
                        style={[styles.choose, chosen && { backgroundColor: GREEN, borderColor: GREEN }]}
                      >
                        <Text style={[styles.chooseText, chosen && { color: '#fff' }]}>{chosen ? '✓ Plan choisi' : 'Choisir ce Plan'}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {stays.length > plans.length && (
                <Text style={[styles.small, { textAlign: 'center', marginVertical: 12 }]}>
                  {stays.length} logements libres à {cityName} pour ces dates.
                </Text>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {selected && (
        <View style={[styles.bar, { paddingBottom: 12 + insets.bottom }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {selected.stay.photos[0] ? <Image source={{ uri: selected.stay.photos[0] }} style={styles.barThumb} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.barTitle} numberOfLines={1}>
                {selected.stay.title}
                {selected.car ? ` + ${selected.car.title}` : ''}
              </Text>
              <Text style={styles.small}>
                <Text style={{ fontWeight: '700', color: '#0f172a' }}>{fcfa(selectedTotal)}</Text>
                {n > 1 ? ` · ${fcfa(perPerson)} par personne` : ''}
              </Text>
            </View>
          </View>
          {tripId ? (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <TouchableOpacity onPress={() => navigation.navigate('Trip', { id: tripId, tab: 'selection' })} style={styles.barBtn}>
                <Text style={styles.barBtnText}>Retour au voyage</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={proposeToTrip}
                disabled={proposing}
                style={[styles.barBtn, { backgroundColor: GREEN, borderColor: GREEN, flex: 1.3 }, proposing && { opacity: 0.6 }]}
              >
                {proposing ? <ActivityIndicator color="#fff" /> : <Text style={[styles.barBtnText, { color: '#fff' }]}>🌴 Proposer au groupe</Text>}
              </TouchableOpacity>
            </View>
          ) : (
          <>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <TouchableOpacity onPress={shareToGroup} disabled={sharing} style={[styles.barBtn, { borderColor: '#25D366' }, sharing && { opacity: 0.6 }]}>
              <Text style={[styles.barBtnText, { color: '#128C7E' }]}>Au groupe</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => pay('solo')} style={styles.barBtn}>
              <Text style={styles.barBtnText}>Je paie tout</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => pay('group')}
              disabled={!canShare}
              style={[styles.barBtn, { backgroundColor: GREEN, borderColor: GREEN, flex: 1.2 }, !canShare && { opacity: 0.4 }]}
            >
              <Text style={[styles.barBtnText, { color: '#fff' }]}>On partage à {n}</Text>
            </TouchableOpacity>
          </View>
          <AddToTripButton
            target={{ propertyId: selected.stay.id, vehicleId: selected.car?.id ?? null, title: `${selected.stay.title}${selected.car ? ` + ${selected.car.title}` : ''}` }}
            label="Ajouter à un voyage de groupe"
            style={{ alignSelf: 'center', marginTop: 8, padding: 4 }}
            textStyle={{ fontSize: 13, fontWeight: '700', color: '#475569', textDecorationLine: 'underline' }}
          />
          </>
          )}
        </View>
      )}

      {shareCode && selected && searched && (
        <PlanShareSheet
          code={shareCode}
          message={planShareMessage({
            code: shareCode,
            city: cityName,
            checkIn: searched.checkIn,
            checkOut: searched.checkOut,
            total: selectedTotal,
            guests: searched.people,
          })}
          onClose={() => setShareCode(null)}
          onOpen={() => {
            const c = shareCode;
            setShareCode(null);
            navigation.navigate('PlanShare', { code: c });
          }}
        />
      )}

      <DestinationSearchModal
        visible={placeOpen}
        initialQuery={placeName}
        onClose={() => setPlaceOpen(false)}
        onSelect={pickPlace}
      />

      <Modal visible={!!gallery} animationType="fade" transparent onRequestClose={() => setGallery(null)}>
        <View style={styles.galleryBg}>
          <TouchableOpacity style={[styles.galleryClose, { top: insets.top + 10 }]} onPress={() => setGallery(null)} hitSlop={12}>
            <Ionicons name="close" size={30} color="#fff" />
          </TouchableOpacity>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
            {(gallery?.photos ?? []).map((ph, i) => (
              <Image key={ph + i} source={{ uri: ph }} style={{ width: SCREEN_W, height: '100%' }} resizeMode="contain" />
            ))}
          </ScrollView>
          <Text style={[styles.galleryTitle, { paddingBottom: insets.bottom + 16 }]} numberOfLines={1}>
            {gallery?.title} · {gallery?.photos.length ?? 0} photos
          </Text>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' },
  hero: { paddingBottom: 56 },
  heroShade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15,23,42,0.62)' },
  topBar: { paddingHorizontal: 14, paddingBottom: 6 },
  backBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center' },
  heroText: { paddingHorizontal: 18, paddingTop: 10 },
  kicker: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600' },
  heroTitle: { color: '#fff', fontSize: 28, lineHeight: 33, fontWeight: '800', marginTop: 4 },
  heroSub: { color: 'rgba(255,255,255,0.85)', fontSize: 15, lineHeight: 21, marginTop: 8 },
  formCard: {
    marginTop: -40, marginHorizontal: 14, backgroundColor: '#fff', borderRadius: 20, padding: 12,
    shadowColor: '#0f172a', shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 8,
  },
  field: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 },
  fieldError: { borderColor: '#f87171' },
  fieldLabel: { fontSize: 11, fontWeight: '700', color: '#64748b', letterSpacing: 0.5, marginBottom: 3 },
  fieldValue: { fontSize: 16, fontWeight: '600', color: '#0f172a' },
  placeholder: { color: '#94a3b8', fontWeight: '400' },
  errorText: { color: '#b91c1c', fontSize: 12, marginTop: 6, marginLeft: 4 },
  ideaChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: '#f1f5f9' },
  ideaText: { fontSize: 13, color: '#0f172a', fontWeight: '600' },
  carField: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  segment: { flexDirection: 'row', backgroundColor: '#f1f5f9', borderRadius: 10, padding: 3 },
  segBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8 },
  segOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, elevation: 1 },
  segText: { fontSize: 14, fontWeight: '700', color: '#64748b' },
  segTextOn: { color: '#0f172a' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#fff' },
  chipOn: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  chipText: { fontSize: 14, color: '#0f172a', fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  groupLink: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#0f172a', borderRadius: 12,
    paddingVertical: 12, marginTop: 12,
  },
  groupLinkText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  budgetBox: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#f8fafc',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8,
  },
  codeLink: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3 },
  codeLinkText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  budgetInput: { minWidth: 110, fontSize: 20, fontWeight: '700', color: '#0f172a', padding: 0 },
  budgetUnit: { color: '#64748b', fontWeight: '600' },
  small: { fontSize: 13, color: '#64748b', lineHeight: 18 },
  primary: {
    backgroundColor: GREEN, borderRadius: 14, paddingVertical: 16, marginTop: 14, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 8, shadowColor: GREEN, shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  primaryText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  loadingBox: { alignItems: 'center', gap: 10, padding: 30 },
  empty: { padding: 24, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', textAlign: 'center' },
  resultsTitle: { fontSize: 22, fontWeight: '800', color: '#0f172a', marginTop: 12 },
  warn: { backgroundColor: '#fffbeb', borderLeftWidth: 4, borderLeftColor: '#f59e0b', padding: 12, marginTop: 12 },
  warnText: { fontSize: 13, color: '#78350f', lineHeight: 19 },
  card: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, overflow: 'hidden', marginTop: 16, backgroundColor: '#fff' },
  cardOn: { borderColor: GREEN, borderWidth: 2 },
  cover: { width: '100%', height: 210 },
  tag: { position: 'absolute', top: 10, left: 10, backgroundColor: '#fff', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 4 },
  tagText: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  count: { position: 'absolute', bottom: 10, left: 10, backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 3 },
  countText: { color: '#fff', fontSize: 11 },
  carThumb: {
    position: 'absolute', top: 170, right: 12, width: 104, height: 72, borderWidth: 3, borderColor: '#fff', borderRadius: 6,
    overflow: 'hidden', backgroundColor: '#f1f5f9', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, elevation: 4,
  },
  cardBody: { padding: 14, paddingTop: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginTop: 4 },
  carChip: { maxWidth: 220, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: '#cbd5e1' },
  carChipText: { fontSize: 12, color: '#0f172a', fontWeight: '600' },
  lines: { marginTop: 12, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between' },
  lineLabel: { fontSize: 14, color: '#475569' },
  totalLine: { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 6, marginTop: 2 },
  total: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  choose: { marginTop: 14, borderWidth: 1, borderColor: '#0f172a', borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  chooseText: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', paddingHorizontal: 14, paddingTop: 12,
    borderTopWidth: 1, borderTopColor: '#e2e8f0', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 10, elevation: 12,
  },
  barThumb: { width: 54, height: 40, borderRadius: 4 },
  barTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  barBtn: { flex: 1, borderWidth: 1, borderColor: '#0f172a', borderRadius: 8, paddingVertical: 11, alignItems: 'center' },
  barBtnText: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  galleryBg: { flex: 1, backgroundColor: '#000' },
  galleryClose: { position: 'absolute', right: 16, zIndex: 2 },
  galleryTitle: { color: '#fff', textAlign: 'center', paddingHorizontal: 16, paddingTop: 10, fontSize: 14 },
});
