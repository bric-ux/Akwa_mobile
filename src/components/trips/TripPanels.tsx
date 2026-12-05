import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useVehicleBookings } from '../../hooks/useVehicleBookings';
import { quoteStays, type PlanStay } from '../../services/planBuilder';
import { quotePlanVehicle } from '../../services/planVehicles';
import {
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
  const [kind, setKind] = useState<'property' | 'vehicle'>('property');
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

  const propertyItems = (items ?? []).filter((i) => i.kind === 'property');
  const vehicleItems = (items ?? []).filter((i) => i.kind === 'vehicle');
  // Classement : le plus voté d'abord (à égalité, le plus ancien).
  const rank = (list: TripItem[]) => [...list].sort((a, b) => b.votes - a.votes || a.created_at.localeCompare(b.created_at));
  const shownKind = propertyItems.length === 0 && vehicleItems.length > 0 ? 'vehicle' : kind;
  const ranked = rank(shownKind === 'property' ? propertyItems : vehicleItems);
  const leader = ranked[0];
  const voterCount = new Set((items ?? []).flatMap((i) => (i.voters ? i.voters.split(', ') : []))).size;

  const isChosen = (it: TripItem) => (it.property_id ? it.property_id === trip.chosen_property_id : it.vehicle_id === trip.chosen_vehicle_id);
  const chooseBlocked = (it: TripItem) => !!busy || (it.kind === 'vehicle' && !isChosen(it) && !!trip.chosen_property_id && !it.with_driver);
  const choose = (it: TripItem) => {
    const chosen = isChosen(it);
    return act(`c-${it.id}`, () =>
      it.kind === 'property'
        ? chooseTrip(trip.id, chosen ? null : it.property_id, chosen ? null : vehicleKeepsDriver ? trip.chosen_vehicle_id : null)
        : chooseTrip(trip.id, trip.chosen_property_id, chosen ? null : it.vehicle_id),
    );
  };
  const openListing = (it: TripItem) =>
    it.property_id
      ? navigation.navigate('PropertyDetails', { propertyId: it.property_id })
      : navigation.navigate('VehicleDetails', { vehicleId: it.vehicle_id });

  const meta = (it: TripItem) =>
    [
      it.subtitle,
      it.capacity ? (it.kind === 'property' ? `${it.capacity} pers.` : `${it.capacity} places`) : null,
      it.kind === 'vehicle' ? (it.with_driver ? 'avec chauffeur' : 'sans chauffeur') : null,
    ]
      .filter(Boolean)
      .join(' · ');

  /** Bulletins : une pastille par membre, pleine s'il a voté pour cette idée, en pointillés sinon. */
  const ballots = (it: TripItem, size = 26, dark = false) => {
    const names = new Set(it.voters ? it.voters.split(', ') : []);
    return (
      <View style={{ flexDirection: 'row' }}>
        {members.slice(0, 8).map((m, i) => {
          const voted = m.user_id === userId ? it.my_vote : names.has(m.first_name);
          return (
            <View
              key={m.user_id}
              style={[
                v.ballot,
                { width: size, height: size, borderRadius: size / 2, marginLeft: i > 0 ? -6 : 0 },
                voted
                  ? { backgroundColor: memberColor(m.user_id), borderWidth: 2, borderColor: dark ? 'rgba(0,0,0,0.4)' : '#fff' }
                  : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: dark ? 'rgba(255,255,255,0.6)' : '#cbd5e1', backgroundColor: dark ? 'transparent' : '#fff' },
              ]}
            >
              {voted && m.avatar_url ? (
                <Image source={{ uri: m.avatar_url }} style={{ width: '100%', height: '100%' }} />
              ) : (
                <Text style={{ fontSize: size * 0.42, fontWeight: '800', color: voted ? '#fff' : dark ? 'rgba(255,255,255,0.7)' : '#94a3b8' }}>
                  {m.first_name.slice(0, 1).toUpperCase()}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    );
  };

  const voteButton = (it: TripItem, big = false) => (
    <TouchableOpacity
      disabled={!open}
      onPress={() => vote(it)}
      activeOpacity={0.8}
      style={[v.vote, big && v.voteBig, it.my_vote ? { backgroundColor: GOLD } : { backgroundColor: big ? '#fff' : '#0f172a' }]}
    >
      <Ionicons name={it.my_vote ? 'thumbs-up' : 'thumbs-up-outline'} size={big ? 16 : 14} color={it.my_vote ? GOLD_INK : big ? '#0f172a' : '#fff'} />
      <Text style={[v.voteText, big && { fontSize: 14 }, { color: it.my_vote ? GOLD_INK : big ? '#0f172a' : '#fff' }]}>
        {it.my_vote ? 'Mon vote' : 'Voter'}
      </Text>
    </TouchableOpacity>
  );

  const stamp = (style: object, fontSize = 13) => (
    <View pointerEvents="none" style={[v.stamp, style]}>
      <Text style={[v.stampText, { fontSize }]}>RETENU</Text>
    </View>
  );

  const price = (it: TripItem, light = false) => {
    const muted = light ? 'rgba(255,255,255,0.7)' : '#64748b';
    const strong = light ? '#fff' : '#0f172a';
    if (!hasDates) {
      if (!it.unit_price) return null;
      return (
        <View>
          <Text style={[v.priceSub, { color: muted }]}>dès</Text>
          <Text style={[v.priceMain, { color: strong }]}>
            {tripFcfa(it.unit_price)}
            <Text style={[v.priceUnit, { color: muted }]}> / {it.kind === 'property' ? 'nuit' : 'jour'}</Text>
          </Text>
        </View>
      );
    }
    const p = prices[it.id];
    if (!p || p.loading) return <ActivityIndicator size="small" color={light ? '#fff' : GREEN} />;
    if (p.total == null) return <Text style={{ fontSize: 13, fontWeight: '700', color: light ? '#fcd34d' : '#b45309' }}>Plus libre à vos dates</Text>;
    return (
      <View>
        <Text style={[v.priceSub, { color: muted }]}>{tripFcfa(p.total)} au total</Text>
        <Text style={[v.priceMain, { color: strong }]}>
          {tripFcfa(p.total / people)}
          <Text style={[v.priceUnit, { color: muted }]}> / pers.</Text>
        </Text>
      </View>
    );
  };

  const actions = (it: TripItem, light = false) => {
    const chosen = isChosen(it);
    const canRemove = open && (it.added_by === userId || isOrganizer);
    if (!(isOrganizer && open) && !canRemove) return null;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
        {isOrganizer && open && (
          <TouchableOpacity disabled={chooseBlocked(it)} onPress={() => choose(it)} style={{ paddingHorizontal: 10, paddingVertical: 6, opacity: chooseBlocked(it) && busy !== `c-${it.id}` ? 0.4 : 1 }}>
            {busy === `c-${it.id}` ? (
              <ActivityIndicator size="small" color={light ? '#fff' : GREEN} />
            ) : (
              <Text style={{ fontSize: 13, fontWeight: '700', color: light ? '#fff' : GREEN }}>{chosen ? 'Annuler le choix' : 'Retenir'}</Text>
            )}
          </TouchableOpacity>
        )}
        {canRemove && (
          <TouchableOpacity disabled={!!busy} onPress={() => act(`r-${it.id}`, () => removeTripItem(it.id))} hitSlop={8} style={{ padding: 6 }}>
            <Ionicons name="trash-outline" size={17} color={light ? 'rgba(255,255,255,0.7)' : '#94a3b8'} />
          </TouchableOpacity>
        )}
      </View>
    );
  };

  /** N° 1 du classement : grande photo, le groupe la voit d'abord. */
  const leaderCard = (it: TripItem) => {
    const chosen = isChosen(it);
    const acts = actions(it, true);
    return (
      <View style={[v.leader, chosen && { borderWidth: 3, borderColor: GREEN }]}>
        <TouchableOpacity activeOpacity={0.9} onPress={() => openListing(it)}>
          <View style={v.leaderPhoto}>
            {it.photo ? <Image source={{ uri: it.photo }} style={StyleSheet.absoluteFill} /> : null}
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.12)' }]} />
            <View style={v.leaderShade} />
            <View style={v.leaderShade2} />
            <Text style={v.leaderRank}>1</Text>
            <View style={v.leaderPill}>
              <Text style={v.leaderPillText}>{it.votes > 0 ? `En tête · ${it.votes} vote${it.votes > 1 ? 's' : ''}` : 'Première idée'}</Text>
            </View>
            {chosen && stamp({ position: 'absolute', right: 18, top: 56, transform: [{ rotate: '8deg' }] }, 16)}
            <View style={v.leaderText}>
              <Text style={v.leaderBy}>Proposé par {it.added_by_name}</Text>
              <Text style={v.leaderTitle} numberOfLines={2}>
                {it.title}
              </Text>
              {meta(it) ? (
                <Text style={v.leaderMeta} numberOfLines={1}>
                  {meta(it)}
                </Text>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
        <View style={v.leaderBar}>
          <View style={{ flexShrink: 1 }}>{price(it, true)}</View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {ballots(it, 24, true)}
            {voteButton(it, true)}
          </View>
        </View>
        {acts ? <View style={v.leaderActs}>{acts}</View> : null}
      </View>
    );
  };

  /** Rang 2 et suivants : une ligne, le numéro en grand à gauche. */
  const rankRow = (it: TripItem, n: number) => {
    const chosen = isChosen(it);
    return (
      <View key={it.id} style={[v.row, chosen && { borderWidth: 2, borderColor: GREEN }]}>
        <Text style={v.rowRank}>{n}</Text>
        <TouchableOpacity activeOpacity={0.85} onPress={() => openListing(it)} style={v.rowThumb}>
          {it.photo ? <Image source={{ uri: it.photo }} style={{ width: '100%', height: '100%' }} /> : null}
          {chosen && stamp({ position: 'absolute', alignSelf: 'center', top: 34, transform: [{ rotate: '-10deg' }] }, 10)}
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0, justifyContent: 'space-between' }}>
          <TouchableOpacity activeOpacity={0.7} onPress={() => openListing(it)}>
            <Text style={v.rowTitle} numberOfLines={1}>
              {it.title}
            </Text>
            <Text style={v.rowMeta} numberOfLines={1}>
              {[meta(it), `par ${it.added_by_name}`].filter(Boolean).join(' · ')}
            </Text>
          </TouchableOpacity>
          <View style={{ marginTop: 6 }}>{price(it)}</View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, gap: 6 }}>
            {ballots(it, 20)}
            {voteButton(it)}
          </View>
          {actions(it)}
        </View>
      </View>
    );
  };

  const mood = !leader
    ? null
    : leader.votes === 0
      ? "Personne n'a encore voté. Lancez-vous."
      : ranked[1] && ranked[1].votes === leader.votes
        ? 'Égalité en tête : il manque une voix pour départager.'
        : `Le groupe penche pour « ${leader.title} ».`;

  const launchBtn = (onPress: () => void) => (
    <TouchableOpacity style={v.launch} onPress={onPress} activeOpacity={0.85}>
      <Text style={v.launchText}>Lancer la cagnotte · {parts} parts</Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ gap: 18 }}>
      {/* Choix retenu : un billet à détacher */}
      {(trip.chosen_property_id || trip.chosen_vehicle_id) && open && (
        <View style={v.ticket}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, padding: 18, paddingBottom: 14 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={v.ticketKicker}>CHOIX DU GROUPE</Text>
              <Text style={v.ticketTitle}>{chosenItems.map((i) => i.title).join(' + ') || '…'}</Text>
              {trip.check_in && trip.check_out ? (
                <Text style={v.ticketDates}>
                  {fmtDay(trip.check_in)} → {fmtDay(trip.check_out)}
                </Text>
              ) : null}
            </View>
            <View style={v.ticketStamp}>
              <Text style={v.ticketStampText}>RETENU</Text>
            </View>
          </View>
          <View style={v.perfo}>
            <View style={[v.notch, { left: -12 }]} />
            <View style={v.perfoLine} />
            <View style={[v.notch, { right: -12 }]} />
          </View>
          <View style={{ padding: 18, paddingTop: 14, gap: 14 }}>
            {hasDates && chosenReady ? (
              <View>
                <Text style={v.ticketLabel}>VOTRE PART</Text>
                <Text style={v.ticketShare}>{tripFcfa(chosenTotal / Math.max(1, parts))}</Text>
                <Text style={v.ticketSmall}>
                  {tripFcfa(chosenTotal)} au total · {members.length} membre{members.length > 1 ? 's' : ''}
                </Text>
              </View>
            ) : null}
            {isOrganizer ? (
              !hasDates ? (
                <Text style={v.ticketWarn}>Ajoutez les dates du voyage pour lancer la cagnotte.</Text>
              ) : members.length < 2 ? (
                <Text style={v.ticketSmall}>Invitez au moins un ami pour partager la cagnotte.</Text>
              ) : vehicleOnly ? (
                vehicleOnlyPrice && !vehicleOnlyPrice.loading && vehicleOnlyPrice.total == null ? (
                  <Text style={v.ticketWarn}>Cette voiture n'est plus libre à vos dates : retenez-en une autre.</Text>
                ) : (
                  launchBtn(() => onLaunchVehiclePot(trip.chosen_vehicle_id!))
                )
              ) : chosenStay ? (
                launchBtn(() => onLaunchPot(chosenStay))
              ) : chosenStay === null ? (
                <Text style={v.ticketWarn}>Ce logement n'est plus libre à vos dates : retenez-en un autre.</Text>
              ) : (
                <ActivityIndicator color="#8FD3A6" style={{ alignSelf: 'flex-start' }} />
              )
            ) : (
              <Text style={v.ticketSmall}>L'organisateur va lancer la cagnotte : chacun paiera sa part ici.</Text>
            )}
          </View>
        </View>
      )}

      {items === null ? (
        <View style={{ gap: 10 }}>
          <View style={[v.skeleton, { height: 220, borderRadius: 26 }]} />
          <View style={[v.skeleton, { height: 110, borderRadius: 22, opacity: 0.6 }]} />
        </View>
      ) : !items.length ? (
        <View style={v.empty}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 8 }}>
            {[1, 2, 3].map((n) => (
              <View key={n} style={[v.emptySlot, n === 1 ? { width: 88, height: 104 } : { width: 60, height: 74 }]}>
                <Text style={v.emptySlotText}>{n}</Text>
              </View>
            ))}
          </View>
          <Text style={v.emptyTitle}>Le classement est vide</Text>
          <Text style={v.emptyText}>
            Proposez des logements et des voitures. Chacun vote, puis {isOrganizer ? 'vous retenez' : "l'organisateur retient"} le gagnant.
          </Text>
          {open && (
            <TouchableOpacity style={v.emptyCta} onPress={() => navigation.navigate('PlanBuilder', tripSearchParams(trip))}>
              <Ionicons name="search" size={16} color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>Trouver la première idée</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <View style={{ gap: 10 }}>
            <View>
              <Text style={v.kicker}>
                LE VOTE · {voterCount}/{members.length} {voterCount > 1 ? 'ONT VOTÉ' : 'A VOTÉ'}
              </Text>
              {mood ? <Text style={v.mood}>{mood}</Text> : null}
            </View>
            {propertyItems.length > 0 && vehicleItems.length > 0 && (
              <View style={v.switch}>
                {(
                  [
                    ['property', 'Logements', propertyItems.length, 'home-outline'],
                    ['vehicle', 'Voitures', vehicleItems.length, 'car-outline'],
                  ] as const
                ).map(([k, label, n, icon]) => (
                  <TouchableOpacity key={k} onPress={() => setKind(k)} style={[v.switchBtn, shownKind === k && v.switchOn]}>
                    <Ionicons name={icon} size={15} color={shownKind === k ? '#0f172a' : '#64748b'} />
                    <Text style={[v.switchText, shownKind === k && { color: '#0f172a' }]}>
                      {label} <Text style={{ color: '#94a3b8' }}>{n}</Text>
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
          {leader ? leaderCard(leader) : null}
          {ranked.slice(1).map((it, i) => rankRow(it, i + 2))}
          {open && (
            <TouchableOpacity style={v.more} onPress={() => navigation.navigate('PlanBuilder', tripSearchParams(trip))} activeOpacity={0.7}>
              <Ionicons name="search" size={16} color="#475569" />
              <Text style={v.moreText}>Proposer une autre idée</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

const GOLD = '#F4B740';
const GOLD_INK = '#3B2A05';
const TICKET = '#12372A';
const MINT = '#8FD3A6';
const SAND = '#F7F5F0';
/** Couleur d'un membre (même palette que la discussion du voyage). */
const MEMBER_COLORS = ['#1F7A5C', '#B0457A', '#C2410C', '#2563EB', '#7C3AED', '#0E7490', '#A16207', '#BE123C'];
const memberColor = (id: string) => MEMBER_COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % MEMBER_COLORS.length];

const v = StyleSheet.create({
  ballot: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  vote: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  voteBig: { paddingHorizontal: 15, paddingVertical: 10 },
  voteText: { fontSize: 13, fontWeight: '700' },
  stamp: { borderWidth: 3, borderColor: GREEN, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 1, backgroundColor: 'rgba(255,255,255,0.88)' },
  stampText: { color: GREEN, fontWeight: '900', letterSpacing: 3 },
  priceSub: { fontSize: 11, fontWeight: '500' },
  priceMain: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  priceUnit: { fontSize: 12, fontWeight: '400' },

  leader: { borderRadius: 26, overflow: 'hidden', backgroundColor: '#0f172a', shadowColor: '#0f172a', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
  leaderPhoto: { height: 250, justifyContent: 'flex-end' },
  leaderShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 150, backgroundColor: 'rgba(0,0,0,0.35)' },
  leaderShade2: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 85, backgroundColor: 'rgba(0,0,0,0.35)' },
  leaderRank: { position: 'absolute', left: -6, top: -34, fontSize: 150, lineHeight: 170, fontWeight: '900', color: 'rgba(255,255,255,0.92)', textShadowColor: 'rgba(0,0,0,0.35)', textShadowRadius: 18, textShadowOffset: { width: 0, height: 4 } },
  leaderPill: { position: 'absolute', right: 14, top: 14, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999 },
  leaderPillText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  leaderText: { padding: 18 },
  leaderBy: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '500' },
  leaderTitle: { color: '#fff', fontSize: 24, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4, marginTop: 3 },
  leaderMeta: { color: 'rgba(255,255,255,0.75)', fontSize: 13, marginTop: 3 },
  leaderBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 18, paddingVertical: 14, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' },
  leaderActs: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 8, paddingVertical: 2 },

  row: { flexDirection: 'row', gap: 10, padding: 10, paddingRight: 12, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: 'rgba(226,232,240,0.9)' },
  rowRank: { width: 26, alignSelf: 'center', textAlign: 'center', fontSize: 34, fontWeight: '900', color: '#e2e8f0', fontVariant: ['tabular-nums'] },
  rowThumb: { width: 92, height: 92, borderRadius: 16, overflow: 'hidden', backgroundColor: '#f1f5f9' },
  rowTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  rowMeta: { fontSize: 12, color: '#64748b', marginTop: 1 },

  kicker: { fontSize: 11, fontWeight: '800', letterSpacing: 2.5, color: '#94a3b8' },
  mood: { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.3, color: '#0f172a', marginTop: 4 },
  switch: { flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: 'rgba(15,23,42,0.06)', borderRadius: 999, padding: 4 },
  switchBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999 },
  switchOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  switchText: { fontSize: 14, fontWeight: '700', color: '#64748b' },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 18, borderRadius: 22, borderWidth: 2, borderStyle: 'dashed', borderColor: '#cbd5e1' },
  moreText: { fontSize: 14, fontWeight: '700', color: '#475569' },

  ticket: { backgroundColor: TICKET, borderRadius: 26, overflow: 'hidden' },
  ticketKicker: { color: MINT, fontSize: 11, fontWeight: '800', letterSpacing: 2.5 },
  ticketTitle: { color: SAND, fontSize: 20, lineHeight: 25, fontWeight: '800', marginTop: 5 },
  ticketDates: { color: 'rgba(255,255,255,0.65)', fontSize: 13, marginTop: 3 },
  ticketStamp: { alignSelf: 'flex-start', borderWidth: 2, borderColor: MINT, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 1, transform: [{ rotate: '6deg' }] },
  ticketStampText: { color: MINT, fontSize: 11, fontWeight: '900', letterSpacing: 2.5 },
  perfo: { height: 24, justifyContent: 'center' },
  perfoLine: { marginHorizontal: 18, borderTopWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.2)' },
  notch: { position: 'absolute', width: 24, height: 24, borderRadius: 12, backgroundColor: SAND },
  ticketLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 11, fontWeight: '600', letterSpacing: 1.5 },
  ticketShare: { color: SAND, fontSize: 32, fontWeight: '900', fontVariant: ['tabular-nums'], marginTop: 2 },
  ticketSmall: { color: 'rgba(255,255,255,0.65)', fontSize: 13, lineHeight: 18, marginTop: 2 },
  ticketWarn: { color: '#fcd34d', fontSize: 13, lineHeight: 18 },
  launch: { backgroundColor: GOLD, borderRadius: 999, paddingVertical: 15, alignItems: 'center' },
  launchText: { color: GOLD_INK, fontSize: 15, fontWeight: '800' },

  skeleton: { backgroundColor: '#e2e8f0' },
  empty: { backgroundColor: '#fff', borderRadius: 26, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(226,232,240,0.9)' },
  emptySlot: { borderRadius: 16, borderWidth: 2, borderStyle: 'dashed', borderColor: '#cbd5e1', padding: 8 },
  emptySlotText: { fontSize: 22, fontWeight: '900', color: '#cbd5e1' },
  emptyTitle: { fontSize: 20, fontWeight: '800', color: '#0f172a', marginTop: 18, letterSpacing: -0.3 },
  emptyText: { fontSize: 14, lineHeight: 20, color: '#475569', textAlign: 'center', marginTop: 4 },
  emptyCta: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0f172a', borderRadius: 999, paddingHorizontal: 20, paddingVertical: 12, marginTop: 18 },
});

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
