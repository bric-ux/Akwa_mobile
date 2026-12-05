import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../services/AuthContext';
import { addTripItem, listMyTrips, listTripItems, removeTripItem, tripDates, type TripSummary } from '../../services/trips';
import { useSearchDatesContext } from '../../contexts/SearchDatesContext';
import type { TripTarget } from './AddToTripSheet';
import { useFavorites } from '../../hooks/useFavorites';
import { useVehicleFavorites } from '../../hooks/useVehicleFavorites';

const GREEN = '#2E7D32';

type TripRow = TripSummary & { itemId: string | null };

/**
 * Le cœur d'une fiche : enregistrer dans « Mes favoris » (privé), dans un voyage de groupe (partagé),
 * ou créer un voyage de groupe avec l'annonce. Les favoris perso ne se mélangent plus aux voyages.
 */
export function SaveSheet({
  open,
  target,
  saved,
  onToggleSaved,
  onClose,
  navigate,
}: {
  /** Navigation (la fenêtre est montée hors des écrans, au niveau du NavigationContainer). */
  navigate: (screen: string, params?: object) => void;
  open: boolean;
  target: TripTarget;
  saved: boolean;
  onToggleSaved: () => Promise<unknown> | void;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const { dates: searchDates } = useSearchDatesContext();
  const [trips, setTrips] = useState<TripRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const key = `${target.propertyId ?? ''}|${target.vehicleId ?? ''}`;

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    setTrips(null);
    (async () => {
      const all = await listMyTrips().catch(() => [] as TripSummary[]);
      const openTrips = all.filter((t) => t.status === 'planning');
      const rows = await Promise.all(
        openTrips.map(async (t) => {
          const items = await listTripItems(t.id).catch(() => []);
          const hit = items.find(
            (i) => (target.propertyId && i.property_id === target.propertyId) || (target.vehicleId && i.vehicle_id === target.vehicleId),
          );
          return { ...t, itemId: hit?.id ?? null };
        }),
      );
      if (!cancelled) setTrips(rows);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key, user?.id]);

  const toggleTrip = async (t: TripRow) => {
    setBusy(t.id);
    try {
      if (t.itemId) {
        await removeTripItem(t.itemId);
        setTrips((p) => p?.map((x) => (x.id === t.id ? { ...x, itemId: null } : x)) ?? p);
      } else {
        await addTripItem(t.id, target.propertyId ?? null, target.vehicleId ?? null);
        const items = await listTripItems(t.id).catch(() => []);
        const hit = items.find(
          (i) => (target.propertyId && i.property_id === target.propertyId) || (target.vehicleId && i.vehicle_id === target.vehicleId),
        );
        setTrips((p) => p?.map((x) => (x.id === t.id ? { ...x, itemId: hit?.id ?? 'added' } : x)) ?? p);
      }
    } catch {
      Alert.alert(
        t.itemId ? 'Retrait impossible' : 'Ajout impossible',
        t.itemId ? "Seul celui qui l'a proposé ou l'organisateur peut le retirer." : "Ce voyage n'accepte plus de propositions.",
      );
    } finally {
      setBusy(null);
    }
  };

  const toggleSaved = async () => {
    setBusy('fav');
    try {
      await onToggleSaved();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={open && !!user} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.bg}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fermer" />
        <View style={s.sheet}>
          <View style={s.head}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Enregistrer</Text>
              <Text style={s.small} numberOfLines={1}>
                {target.title}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color="#0f172a" />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingTop: 14 }}>
            <TouchableOpacity style={[s.row, saved && s.rowOn]} disabled={busy === 'fav'} onPress={toggleSaved}>
              <View style={[s.icon, { backgroundColor: '#fef2f2' }]}>
                <Ionicons name={saved ? 'heart' : 'heart-outline'} size={22} color="#e11d48" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>Mes favoris</Text>
                <Text style={s.small}>Rien que pour vous</Text>
              </View>
              {busy === 'fav' ? (
                <ActivityIndicator size="small" color={GREEN} />
              ) : (
                <Ionicons name={saved ? 'checkmark-circle' : 'add-circle-outline'} size={26} color={saved ? GREEN : '#94a3b8'} />
              )}
            </TouchableOpacity>

            <Text style={s.section}>VOYAGES DE GROUPE</Text>
            {trips === null ? (
              <ActivityIndicator color={GREEN} style={{ marginVertical: 12 }} />
            ) : (
              trips.map((t) => (
                <TouchableOpacity key={t.id} style={[s.row, !!t.itemId && s.rowOn]} disabled={!!busy} onPress={() => toggleTrip(t)}>
                  <View style={s.icon}>
                    <Text style={{ fontSize: 20 }}>🌴</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {t.name}
                    </Text>
                    <Text style={s.small} numberOfLines={1}>
                      {[`${t.member_count} membre${t.member_count > 1 ? 's' : ''}`, t.place_name, tripDates(t)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {busy === t.id ? (
                    <ActivityIndicator size="small" color={GREEN} />
                  ) : (
                    <Ionicons name={t.itemId ? 'checkmark-circle' : 'add-circle-outline'} size={26} color={t.itemId ? GREEN : '#94a3b8'} />
                  )}
                </TouchableOpacity>
              ))
            )}
            <TouchableOpacity
              style={s.create}
              onPress={() => {
                onClose();
                navigate('Trips', {
                  create: true,
                  propertyId: target.propertyId ?? undefined,
                  vehicleId: target.vehicleId ?? undefined,
                  prefill: searchDates.checkIn && searchDates.checkOut ? { checkIn: searchDates.checkIn, checkOut: searchDates.checkOut } : undefined,
                });
              }}
            >
              <Ionicons name="add" size={18} color="#334155" />
              <Text style={s.createText}>Nouveau voyage de groupe</Text>
            </TouchableOpacity>
            <Text style={[s.small, { textAlign: 'center', marginTop: 4 }]}>
              Vos favoris restent privés. Un voyage de groupe est partagé avec ses membres, qui votent.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  bg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, maxHeight: '85%' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b' },
  section: { fontSize: 12, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 10 },
  rowOn: { borderColor: 'rgba(46,125,50,0.4)', backgroundColor: 'rgba(46,125,50,0.05)' },
  icon: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(46,125,50,0.1)', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  create: { flexDirection: 'row', gap: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: '#cbd5e1', borderRadius: 14, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  createText: { fontWeight: '700', color: '#334155' },
});

type SaveRequest = { kind: 'property' | 'vehicle'; id: string; title: string };
const SaveSheetContext = createContext<{ openSave: (r: SaveRequest) => void } | null>(null);

/**
 * Une seule fenêtre « Enregistrer » pour toute l'appli : tous les cœurs (cartes, fiches) l'ouvrent,
 * comme sur la fiche logement. Favoris perso (privé) et voyages de groupe (partagés) restent séparés.
 */
export function SaveSheetProvider({
  children,
  navigate,
}: {
  children: React.ReactNode;
  navigate: (screen: string, params?: object) => void;
}) {
  const [req, setReq] = useState<SaveRequest | null>(null);
  const props = useFavorites();
  const cars = useVehicleFavorites();
  const saved = req ? (req.kind === 'property' ? props.isFavoriteSync(req.id) : cars.isFavoriteSync(req.id)) : false;
  const toggle = async () => {
    if (!req) return;
    try {
      if (req.kind === 'property') await props.toggleFavorite(req.id);
      else {
        await cars.toggleFavorite(req.id);
        await cars.refreshCache?.();
      }
    } catch (e: any) {
      Alert.alert('Erreur', e?.message || 'Impossible de modifier les favoris');
    }
  };
  const openSave = useCallback((r: SaveRequest) => setReq(r), []);
  const value = useMemo(() => ({ openSave }), [openSave]);
  return (
    <SaveSheetContext.Provider value={value}>
      {children}
      <SaveSheet
        open={!!req}
        target={req ? (req.kind === 'property' ? { propertyId: req.id, title: req.title } : { vehicleId: req.id, title: req.title }) : { title: '' }}
        saved={saved}
        onToggleSaved={toggle}
        onClose={() => setReq(null)}
        navigate={navigate}
      />
    </SaveSheetContext.Provider>
  );
}

/** openSave : ouvre « Enregistrer » (null hors du fournisseur : garder l'ancien comportement). */
export const useSaveSheet = () => useContext(SaveSheetContext);
