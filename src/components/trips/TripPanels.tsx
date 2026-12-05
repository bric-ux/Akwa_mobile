import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useVehicleBookings } from '../../hooks/useVehicleBookings';
import { quoteStays, type PlanStay } from '../../services/planBuilder';
import { quotePlanVehicle } from '../../services/planVehicles';
import {
  addTripFavorites,
  cancelTripPot,
  chooseTrip,
  countdown,
  listTripItems,
  nudgeTrip,
  payTripShare,
  removeTripItem,
  tripFcfa,
  voteTripItem,
  type Trip,
  type TripItem,
  type TripMember,
  type TripPot,
  type TripStay,
} from '../../services/trips';

const GREEN = '#2E7D32';
const fmtDay = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });
const fmtDt = (s: string) =>
  new Date(s).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Paramètres de « Monte ton Plan » pour chercher depuis le voyage (les Plans y sont proposés). */
export function tripSearchParams(trip: Trip) {
  return {
    tripId: trip.id,
    cityId: trip.location_id ?? undefined,
    placeName: trip.place_name ?? undefined,
    checkIn: trip.check_in ?? undefined,
    checkOut: trip.check_out ?? undefined,
    guests: trip.guests ?? undefined,
    budget: trip.budget ?? undefined,
  };
}

type Priced = { total: number | null; loading: boolean };

// ———————————————————————————————————————— Sélection

export function TripShortlist({
  trip,
  members,
  userId,
  isOrganizer,
  refreshKey,
  onLaunchPot,
  onLaunchVehiclePot,
}: {
  trip: Trip;
  members: TripMember[];
  userId: string;
  isOrganizer: boolean;
  refreshKey: number;
  onLaunchPot: (stay: PlanStay) => void;
  /** Voyage avec seulement une voiture : cagnotte sur la location. */
  onLaunchVehiclePot: (vehicleId: string) => void;
}) {
  const navigation = useNavigation<any>();
  const { createBooking: quoteVehicle } = useVehicleBookings();
  const [items, setItems] = useState<TripItem[] | null>(null);
  const [prices, setPrices] = useState<Record<string, Priced>>({});
  const [stays, setStays] = useState<Map<string, PlanStay | null>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const people = Math.max(1, trip.guests || members.length);
  const hasDates = !!(trip.check_in && trip.check_out);
  const open = trip.status === 'planning';

  const load = useCallback(async () => {
    const list = await listTripItems(trip.id).catch(() => [] as TripItem[]);
    setItems(list);
    if (!hasDates) return;
    setPrices((prev) => {
      const next = { ...prev };
      for (const it of list) if (!next[it.id]) next[it.id] = { total: null, loading: true };
      return next;
    });
    const quoted = await quoteStays(
      list.filter((i) => i.property_id).map((i) => i.property_id!),
      trip.check_in!,
      trip.check_out!,
    ).catch(() => new Map<string, PlanStay | null>());
    setStays(quoted);
    setPrices((prev) => {
      const next = { ...prev };
      for (const it of list) if (it.property_id) next[it.id] = { total: quoted.get(it.property_id)?.total ?? null, loading: false };
      return next;
    });
    await Promise.all(
      list
        .filter((i) => i.vehicle_id)
        .map(async (it) => {
          const q = await quotePlanVehicle({
            vehicleId: it.vehicle_id!,
            locationId: trip.location_id,
            checkIn: trip.check_in!,
            checkOut: trip.check_out!,
            quote: quoteVehicle as never,
            withDriver: it.with_driver,
          });
          setPrices((prev) => ({ ...prev, [it.id]: { total: q?.totalPrice ?? null, loading: false } }));
        }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id, trip.check_in, trip.check_out, trip.location_id, hasDates]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      await load();
    } catch {
      Alert.alert('Action impossible', 'Réessayez dans un instant.');
    } finally {
      setBusy(null);
    }
  };

  const vote = (it: TripItem) => {
    setItems((prev) => prev?.map((x) => (x.id === it.id ? { ...x, my_vote: !x.my_vote, votes: x.votes + (x.my_vote ? -1 : 1) } : x)) ?? prev);
    voteTripItem(it.id, !it.my_vote).then(load, load);
  };

  const chosenStay = trip.chosen_property_id ? stays.get(trip.chosen_property_id) : undefined;
  // Une voiture retenue reste avec un logement seulement si elle a un chauffeur (le Plan).
  const vehicleKeepsDriver = !!(items ?? []).find((i) => i.vehicle_id && i.vehicle_id === trip.chosen_vehicle_id)?.with_driver;
  const vehicleOnly = !trip.chosen_property_id && !!trip.chosen_vehicle_id;
  const vehicleOnlyPrice = vehicleOnly ? prices[(items ?? []).find((i) => i.vehicle_id === trip.chosen_vehicle_id)?.id ?? ''] : undefined;
  const chosenItems = (items ?? []).filter(
    (i) => (i.property_id && i.property_id === trip.chosen_property_id) || (i.vehicle_id && i.vehicle_id === trip.chosen_vehicle_id),
  );
  const chosenTotal = chosenItems.reduce((a, i) => a + (prices[i.id]?.total ?? 0), 0);
  const chosenReady = chosenItems.length > 0 && chosenItems.every((i) => prices[i.id]?.total != null);
  const parts = Math.min(10, members.length);

  const card = (it: TripItem) => {
    const price = prices[it.id];
    const chosen = it.property_id ? it.property_id === trip.chosen_property_id : it.vehicle_id === trip.chosen_vehicle_id;
    const canRemove = open && (it.added_by === userId || isOrganizer);
    const openListing = () =>
      it.property_id
        ? navigation.navigate('PropertyDetails', { propertyId: it.property_id })
        : navigation.navigate('VehicleDetails', { vehicleId: it.vehicle_id });
    return (
      <View key={it.id} style={[s.card, chosen && { borderColor: GREEN, borderWidth: 2 }]}>
        <TouchableOpacity style={{ flexDirection: 'row', gap: 12, padding: 12 }} onPress={openListing} activeOpacity={0.8}>
          <View style={s.thumb}>
            {it.photo ? <Image source={{ uri: it.photo }} style={{ width: '100%', height: '100%' }} /> : null}
            {chosen && (
              <View style={s.chosenBadge}>
                <Text style={s.chosenBadgeText}>✓ Retenu</Text>
              </View>
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.cardTitle} numberOfLines={2}>
              {it.title}
            </Text>
            <Text style={s.small} numberOfLines={1}>
              {[
                it.subtitle,
                it.capacity ? (it.kind === 'property' ? `${it.capacity} pers.` : `${it.capacity} places`) : null,
                it.kind === 'vehicle' ? (it.with_driver ? 'avec chauffeur' : 'sans chauffeur') : null,
                `par ${it.added_by_name}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            <View style={{ marginTop: 6 }}>
              {!hasDates ? (
                it.unit_price ? (
                  <Text style={s.price}>
                    dès <Text style={{ fontWeight: '800' }}>{tripFcfa(it.unit_price)}</Text> / {it.kind === 'property' ? 'nuit' : 'jour'}
                  </Text>
                ) : null
              ) : !price || price.loading ? (
                <Text style={s.small}>Prix pour vos dates…</Text>
              ) : price.total == null ? (
                <Text style={[s.small, { color: '#b45309', fontWeight: '600' }]}>Indisponible à vos dates</Text>
              ) : (
                <Text style={s.price}>
                  <Text style={{ fontWeight: '800', color: '#0f172a', fontSize: 15 }}>{tripFcfa(price.total)}</Text>
                  {`  ·  ${tripFcfa(price.total / people)} / pers.`}
                </Text>
              )}
            </View>
          </View>
        </TouchableOpacity>
        <View style={s.cardBar}>
          <TouchableOpacity disabled={!open} onPress={() => vote(it)} style={[s.voteBtn, it.my_vote && { backgroundColor: GREEN }]}>
            <Ionicons name="thumbs-up" size={15} color={it.my_vote ? '#fff' : '#334155'} />
            <Text style={[s.voteText, it.my_vote && { color: '#fff' }]}>
              {it.votes ? `${it.votes} ` : ''}
              {it.my_vote ? "J'aime" : 'Je vote'}
            </Text>
          </TouchableOpacity>
          <Text style={[s.small, { flex: 1 }]} numberOfLines={1}>
            {it.voters ?? ''}
          </Text>
          {isOrganizer && open && (
            <TouchableOpacity
              disabled={!!busy || (it.kind === 'vehicle' && !chosen && !!trip.chosen_property_id && !it.with_driver)}
              onPress={() =>
                act(`c-${it.id}`, () =>
                  it.kind === 'property'
                    ? chooseTrip(trip.id, chosen ? null : it.property_id, chosen ? null : vehicleKeepsDriver ? trip.chosen_vehicle_id : null)
                    : chooseTrip(trip.id, trip.chosen_property_id, chosen ? null : it.vehicle_id),
                )
              }
              style={[
                s.chooseBtn,
                chosen && { backgroundColor: '#0f172a', borderColor: '#0f172a' },
                it.kind === 'vehicle' && !chosen && !!trip.chosen_property_id && !it.with_driver && { opacity: 0.4 },
              ]}
            >
              {busy === `c-${it.id}` ? (
                <ActivityIndicator size="small" color={chosen ? '#fff' : '#0f172a'} />
              ) : (
                <Text style={[s.chooseText, chosen && { color: '#fff' }]}>{chosen ? 'Retenu ✓' : 'Retenir'}</Text>
              )}
            </TouchableOpacity>
          )}
          {canRemove && (
            <TouchableOpacity disabled={!!busy} onPress={() => act(`r-${it.id}`, () => removeTripItem(it.id))} hitSlop={8} style={{ padding: 6 }}>
              <Ionicons name="trash-outline" size={18} color="#94a3b8" />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const props = (items ?? []).filter((i) => i.kind === 'property');
  const cars = (items ?? []).filter((i) => i.kind === 'vehicle');

  return (
    <View style={{ gap: 14 }}>
      {(trip.chosen_property_id || trip.chosen_vehicle_id) && open && (
        <View style={s.chosenBox}>
          <Text style={s.chosenLabel}>CHOIX RETENU</Text>
          <Text style={s.cardTitle}>{chosenItems.map((i) => i.title).join(' + ') || '…'}</Text>
          {hasDates && chosenReady ? (
            <Text style={s.price}>
              {tripFcfa(chosenTotal)} · soit {tripFcfa(chosenTotal / Math.max(1, parts))} par membre ({members.length})
            </Text>
          ) : null}
          {isOrganizer ? (
            !hasDates ? (
              <Text style={[s.small, { color: '#b45309', marginTop: 6 }]}>Ajoutez les dates du voyage pour lancer la cagnotte.</Text>
            ) : members.length < 2 ? (
              <Text style={[s.small, { marginTop: 6 }]}>Invitez au moins un ami pour partager la cagnotte.</Text>
            ) : vehicleOnly ? (
              vehicleOnlyPrice && !vehicleOnlyPrice.loading && vehicleOnlyPrice.total == null ? (
                <Text style={[s.small, { color: '#b45309', marginTop: 6 }]}>Cette voiture n'est plus libre à vos dates : retenez-en une autre.</Text>
              ) : (
                <TouchableOpacity style={s.cta} onPress={() => onLaunchVehiclePot(trip.chosen_vehicle_id!)}>
                  <Text style={s.ctaText}>Lancer la cagnotte · {parts} parts</Text>
                </TouchableOpacity>
              )
            ) : chosenStay ? (
              <TouchableOpacity style={s.cta} onPress={() => onLaunchPot(chosenStay)}>
                <Text style={s.ctaText}>Lancer la cagnotte · {parts} parts</Text>
              </TouchableOpacity>
            ) : chosenStay === null ? (
              <Text style={[s.small, { color: '#b45309', marginTop: 6 }]}>Ce logement n'est plus libre à vos dates : retenez-en un autre.</Text>
            ) : (
              <ActivityIndicator color={GREEN} style={{ marginTop: 10, alignSelf: 'flex-start' }} />
            )
          ) : (
            <Text style={[s.small, { marginTop: 6 }]}>L'organisateur va lancer la cagnotte : chacun paiera sa part ici.</Text>
          )}
        </View>
      )}

      {open && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity style={[s.toolBtn, { backgroundColor: '#0f172a' }]} onPress={() => navigation.navigate('PlanBuilder', tripSearchParams(trip))}>
            <Ionicons name="search" size={16} color="#fff" />
            <Text style={[s.toolText, { color: '#fff' }]}>Chercher des idées</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.toolBtn}
            disabled={busy === 'fav'}
            onPress={() =>
              act('fav', async () => {
                const n = await addTripFavorites(trip.id);
                if (!n) Alert.alert('Aucun nouveau favori', 'Ajoutez des logements à vos favoris (cœur) puis revenez.');
              })
            }
          >
            {busy === 'fav' ? <ActivityIndicator size="small" color="#0f172a" /> : <Ionicons name="heart-outline" size={16} color="#0f172a" />}
            <Text style={s.toolText}>Mes favoris</Text>
          </TouchableOpacity>
        </View>
      )}

      {items === null ? (
        <ActivityIndicator color={GREEN} style={{ marginTop: 20 }} />
      ) : !items.length ? (
        <View style={s.empty}>
          <Text style={s.cardTitle}>La sélection est vide</Text>
          <Text style={[s.small, { textAlign: 'center', marginTop: 4, fontSize: 14, lineHeight: 20 }]}>
            Proposez des logements et des voitures : chacun vote, puis {isOrganizer ? 'vous retenez' : "l'organisateur retient"} le meilleur.
          </Text>
        </View>
      ) : (
        <>
          {props.length > 0 && (
            <View style={{ gap: 10 }}>
              <Text style={s.section}>🏡 LOGEMENTS ({props.length})</Text>
              {props.map(card)}
            </View>
          )}
          {cars.length > 0 && (
            <View style={{ gap: 10 }}>
              <Text style={s.section}>🚗 VOITURES ({cars.length})</Text>
              {cars.map(card)}
            </View>
          )}
        </>
      )}
    </View>
  );
}

// ———————————————————————————————————————— Cagnotte

export function TripPotCard({ trip, pot, isOrganizer, onChanged }: { trip: Trip; pot: TripPot; isOrganizer: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<{ shareId?: string; remaining?: boolean; amount: number } | null>(null);
  const mine = pot.shares.find((x) => x.mine);
  const pct = Math.min(100, Math.round((pot.paid / Math.max(1, pot.total)) * 100));
  const paidCount = pot.shares.filter((x) => x.status === 'paid').length;
  const missing = pot.total - pot.paid;
  const collecting = pot.status === 'collecting';
  const hoursLeft = Math.max(0, Math.round((new Date(pot.deadline).getTime() - Date.now()) / 3600000));

  const go = async (method: 'wave' | 'card') => {
    if (!payFor) return;
    setBusy(method);
    try {
      const url = await payTripShare({ code: pot.code, shareId: payFor.shareId, remaining: payFor.remaining, method });
      setPayFor(null);
      await Linking.openURL(url);
    } catch (e) {
      Alert.alert('Paiement', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      Alert.alert(ok);
      onChanged();
    } catch {
      Alert.alert('Action impossible', key === 'nudge' ? 'Une relance est possible toutes les 3 heures.' : 'Réessayez dans un instant.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={s.potCard}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={s.cardTitle}>Cagnotte</Text>
        {collecting && <Text style={s.small}>{hoursLeft > 0 ? `encore ${hoursLeft} h` : 'se termine bientôt'}</Text>}
      </View>
      <Text style={[s.price, { marginTop: 2 }]}>
        <Text style={{ fontWeight: '800', color: '#0f172a' }}>{tripFcfa(pot.paid)}</Text> sur {tripFcfa(pot.total)} · {paidCount}/{pot.shares.length} parts
      </Text>
      <View style={s.bar}>
        <View style={[s.barFill, { width: `${pct}%` }]} />
      </View>
      {!collecting && pot.status !== 'booked' && <Text style={[s.small, { marginTop: 6 }]}>Tout est payé : réservation en cours…</Text>}
      <View style={{ marginTop: 8 }}>
        {pot.shares.map((x) => (
          <View key={x.id} style={s.shareRow}>
            <View style={[s.shareDot, x.status === 'paid' && { backgroundColor: GREEN }]}>
              {x.status === 'paid' ? <Ionicons name="checkmark" size={14} color="#fff" /> : <Text style={s.shareInitial}>{x.name.slice(0, 1).toUpperCase()}</Text>}
            </View>
            <Text style={[s.price, { flex: 1 }]} numberOfLines={1}>
              {x.mine ? 'Ma part' : x.name}
              {!x.member ? ' · part libre' : ''}
            </Text>
            <Text style={[s.price, { fontWeight: '700', color: x.status === 'paid' ? GREEN : '#0f172a' }]}>{tripFcfa(x.amount)}</Text>
          </View>
        ))}
      </View>
      {collecting && (
        <View style={{ gap: 8, marginTop: 10 }}>
          {mine && mine.status === 'pending' && (
            <TouchableOpacity style={[s.cta, { marginTop: 0 }]} onPress={() => setPayFor({ shareId: mine.id, amount: mine.amount })}>
              <Text style={s.ctaText}>Payer ma part · {tripFcfa(mine.amount)}</Text>
            </TouchableOpacity>
          )}
          {mine && mine.status === 'paid' && (
            <View style={s.paidBox}>
              <Text style={{ color: GREEN, fontWeight: '700' }}>Ma part est payée ✓</Text>
            </View>
          )}
          {isOrganizer && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity style={s.toolBtn} disabled={!!busy || missing <= 0} onPress={() => run('nudge', () => nudgeTrip(trip.id), 'Relance envoyée au groupe')}>
                {busy === 'nudge' ? <ActivityIndicator size="small" color="#0f172a" /> : <Text style={s.toolText}>⏰ Relancer</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={s.toolBtn} disabled={!!busy || missing <= 0} onPress={() => setPayFor({ remaining: true, amount: missing })}>
                <Text style={s.toolText}>Payer le reste</Text>
              </TouchableOpacity>
            </View>
          )}
          {isOrganizer && (
            <TouchableOpacity
              onPress={() =>
                Alert.alert('Annuler la cagnotte ?', 'Chaque paiement déjà fait sera remboursé.', [
                  { text: 'Non', style: 'cancel' },
                  { text: 'Annuler la cagnotte', style: 'destructive', onPress: () => run('cancel', () => cancelTripPot(pot.code), 'Cagnotte annulée') },
                ])
              }
              style={{ alignSelf: 'center', padding: 6 }}
            >
              <Text style={[s.small, { fontWeight: '700' }]}>Annuler la cagnotte</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <Modal visible={!!payFor} transparent animationType="slide" onRequestClose={() => {
        if (!busy) setPayFor(null);
      }}>
        <TouchableOpacity activeOpacity={1} style={s.sheetBg} onPress={() => !busy && setPayFor(null)}>
          <TouchableOpacity activeOpacity={1} style={s.sheet}>
            <Text style={s.small}>{payFor?.remaining ? 'Payer le reste' : 'Payer ma part'}</Text>
            <Text style={{ fontSize: 30, fontWeight: '800', color: '#0f172a' }}>{tripFcfa(payFor?.amount ?? 0)}</Text>
            <TouchableOpacity style={[s.payBtn, { backgroundColor: '#1DC8FF', borderColor: '#1DC8FF', marginTop: 18 }]} disabled={!!busy} onPress={() => go('wave')}>
              {busy === 'wave' ? <ActivityIndicator color="#0f172a" /> : <Text style={s.payText}>Payer avec Wave</Text>}
            </TouchableOpacity>
            <TouchableOpacity style={[s.payBtn, { marginTop: 10 }]} disabled={!!busy} onPress={() => go('card')}>
              {busy === 'card' ? <ActivityIndicator color="#0f172a" /> : <Text style={s.payText}>Payer par carte</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setPayFor(null)} disabled={!!busy} style={{ alignSelf: 'center', marginTop: 14 }}>
              <Text style={[s.small, { fontWeight: '700', fontSize: 14 }]}>Annuler</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

// ———————————————————————————————————————— Séjour réservé

const BOOKING_LABEL: Record<string, { text: string; bg: string; fg: string }> = {
  pending: { text: 'En attente de confirmation', bg: '#fef3c7', fg: '#92400e' },
  confirmed: { text: 'Confirmé', bg: 'rgba(46,125,50,0.12)', fg: GREEN },
  completed: { text: 'Terminé', bg: '#f1f5f9', fg: '#334155' },
  cancelled: { text: 'Annulé', bg: '#fee2e2', fg: '#b91c1c' },
};

function StatusPill({ status }: { status: string | null }) {
  const l = status ? BOOKING_LABEL[status] : null;
  if (!l) return null;
  return (
    <View style={{ backgroundColor: l.bg, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <Text style={{ color: l.fg, fontSize: 11, fontWeight: '700' }}>{l.text}</Text>
    </View>
  );
}

export function TripStayView({ stay, isOrganizer }: { stay: TripStay | null | undefined; isOrganizer: boolean }) {
  const navigation = useNavigation<any>();
  if (stay === undefined) return <ActivityIndicator color={GREEN} style={{ marginTop: 20 }} />;
  if (!stay) return <Text style={[s.small, { fontSize: 14 }]}>Le séjour apparaîtra ici une fois la cagnotte complète.</Text>;
  const p = stay.property;
  const v = stay.vehicle;
  const cd = countdown(stay.check_in);
  return (
    <View style={{ gap: 12 }}>
      <View style={s.stayHero}>
        <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13 }}>Votre séjour</Text>
        <Text style={{ color: '#fff', fontSize: 30, fontWeight: '800' }}>{cd ?? 'Séjour passé'}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, marginTop: 2 }}>
          {fmtDay(stay.check_in)} → {fmtDay(stay.check_out)} · {stay.guests} pers. · {tripFcfa(stay.total)} réglés à plusieurs
        </Text>
        {stay.group_status === 'needs_admin' && (
          <Text style={{ color: '#fff', fontSize: 13, marginTop: 8 }}>AkwaHome vérifie la réservation et revient vers vous très vite.</Text>
        )}
      </View>
      {p && (
        <View style={s.card}>
          {p.photo ? <Image source={{ uri: p.photo }} style={{ width: '100%', height: 180 }} /> : null}
          <View style={{ padding: 14, gap: 6 }}>
            <TouchableOpacity onPress={() => navigation.navigate('PropertyDetails', { propertyId: p.id })}>
              <Text style={s.cardTitle}>{p.title}</Text>
            </TouchableOpacity>
            <StatusPill status={p.booking_status} />
            <Text style={s.small}>
              Chez {p.host_name}
              {p.location_label ? ` · ${p.location_label}` : ''}
            </Text>
            {p.check_in_time ? <Text style={s.price}>Arrivée à partir de {p.check_in_time.slice(0, 5).replace(':', 'h')}</Text> : null}
            {p.address ? (
              <View style={s.addressBox}>
                <Ionicons name="location-outline" size={16} color="#64748b" />
                <Text style={[s.price, { flex: 1 }]}>{p.address}</Text>
                {p.latitude != null && p.longitude != null && (
                  <TouchableOpacity onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`)}>
                    <Text style={{ color: GREEN, fontWeight: '700' }}>Itinéraire</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <Text style={s.small}>L'adresse exacte s'affiche ici dès que l'hôte confirme.</Text>
            )}
            {isOrganizer && stay.organizer_booking_id ? (
              <TouchableOpacity onPress={() => navigation.navigate('MyBookings')}>
                <Text style={{ fontWeight: '700', color: '#0f172a', textDecorationLine: 'underline', marginTop: 4 }}>
                  Voir la réservation et écrire à l'hôte
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}
      {v && (
        <View style={[s.card, { flexDirection: 'row', gap: 12, padding: 12 }]}>
          {v.photo ? <Image source={{ uri: v.photo }} style={{ width: 90, height: 72, borderRadius: 10 }} /> : null}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.cardTitle}>{v.title}</Text>
            <StatusPill status={v.booking_status} />
            <Text style={s.small}>Avec chauffeur</Text>
            {v.start_datetime && v.end_datetime ? (
              <Text style={s.price}>
                {fmtDt(v.start_datetime)} → {fmtDt(v.end_datetime)}
              </Text>
            ) : null}
            {v.pickup_location ? <Text style={s.price}>Prise en charge : {v.pickup_location}</Text> : null}
          </View>
        </View>
      )}
      <View style={[s.card, { padding: 14 }]}>
        <Text style={s.cardTitle}>Bon à savoir</Text>
        <Text style={[s.price, { marginTop: 4 }]}>• Si l'hôte ne confirme pas, chacun est remboursé automatiquement.</Text>
        <Text style={s.price}>• Continuez à vous organiser dans la discussion : arrivée, courses, covoiturage…</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  small: { fontSize: 12, color: '#64748b' },
  price: { fontSize: 13, color: '#334155', lineHeight: 19 },
  section: { fontSize: 12, fontWeight: '800', color: '#64748b', letterSpacing: 0.5 },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', overflow: 'hidden' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  thumb: { width: 104, height: 88, borderRadius: 12, overflow: 'hidden', backgroundColor: '#f1f5f9' },
  chosenBadge: { position: 'absolute', top: 6, left: 6, backgroundColor: GREEN, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
  chosenBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  cardBar: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 8 },
  voteBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#f1f5f9', borderRadius: 16, paddingHorizontal: 11, paddingVertical: 6 },
  voteText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  chooseBtn: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, minWidth: 70, alignItems: 'center' },
  chooseText: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  chosenBox: { backgroundColor: 'rgba(46,125,50,0.07)', borderWidth: 1, borderColor: 'rgba(46,125,50,0.25)', borderRadius: 16, padding: 14, gap: 2 },
  chosenLabel: { fontSize: 11, fontWeight: '800', color: GREEN, letterSpacing: 0.5 },
  cta: { marginTop: 12, backgroundColor: GREEN, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  ctaText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  toolBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: '#cbd5e1',
    backgroundColor: '#fff', borderRadius: 12, paddingVertical: 12,
  },
  toolText: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#cbd5e1', borderRadius: 16, padding: 20, alignItems: 'center', backgroundColor: '#fff' },
  potCard: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', padding: 14 },
  bar: { height: 9, borderRadius: 5, backgroundColor: '#f1f5f9', marginTop: 8, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: GREEN, borderRadius: 5 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  shareDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  shareInitial: { fontSize: 12, fontWeight: '800', color: '#64748b' },
  paidBox: { backgroundColor: 'rgba(46,125,50,0.1)', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 34 },
  payBtn: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  payText: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  stayHero: { backgroundColor: '#0f172a', borderRadius: 18, padding: 18 },
  addressBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: '#f8fafc', borderRadius: 12, padding: 10, marginTop: 4 },
});
