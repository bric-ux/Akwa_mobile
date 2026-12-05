import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../../services/AuthContext';
import { addTripItem, listMyTrips, tripDates, type TripSummary } from '../../services/trips';
import { useSearchDatesContext } from '../../contexts/SearchDatesContext';

const GREEN = '#2E7D32';
export type TripTarget = { propertyId?: string | null; vehicleId?: string | null; title: string };

/** Choisir le voyage auquel proposer un logement et/ou une voiture avec chauffeur. */
export function AddToTripSheet({ target, onClose }: { target: TripTarget | null; onClose: () => void }) {
  const { dates: searchDates } = useSearchDatesContext();
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Chargé à l'ouverture seulement : la fiche se redessine souvent (nouvel objet target à chaque fois),
  // ce qui relançait le chargement en boucle (fenêtre qui clignote, « ✓ Voir » effacé).
  const isOpen = !!target && !!user;
  const targetKey = target ? `${target.propertyId ?? ''}|${target.vehicleId ?? ''}` : '';
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setTrips(null);
    setDone(null);
    listMyTrips()
      .then((l) => !cancelled && setTrips(l.filter((t) => t.status === 'planning' || t.status === 'paying')))
      .catch(() => !cancelled && setTrips([]));
    return () => {
      cancelled = true;
    };
  }, [isOpen, targetKey, user?.id]);

  const add = async (t: TripSummary) => {
    if (!target) return;
    setBusy(t.id);
    try {
      const n = await addTripItem(t.id, target.propertyId ?? null, target.vehicleId ?? null);
      setDone(t.id);
      if (!n) Alert.alert(`Déjà dans « ${t.name} »`);
    } catch {
      Alert.alert('Ajout impossible', "Ce voyage n'accepte plus de propositions.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={isOpen} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.bg}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fermer" />
        <View style={s.sheet}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Organiser en groupe</Text>
              <Text style={s.small} numberOfLines={1}>
                {target?.title}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color="#0f172a" />
            </TouchableOpacity>
          </View>
          {trips === null ? (
            <ActivityIndicator color={GREEN} style={{ marginVertical: 24 }} />
          ) : (
            <ScrollView style={{ maxHeight: 360, marginTop: 14 }} contentContainerStyle={{ gap: 8 }}>
              {trips.map((t) => (
                <View key={t.id} style={s.row}>
                  <View style={s.icon}>
                    <Text style={{ fontSize: 20 }}>🌴</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {t.name}
                    </Text>
                    <Text style={s.small} numberOfLines={1}>
                      {[t.place_name, tripDates(t)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {done === t.id ? (
                    <TouchableOpacity
                      style={[s.btn, { backgroundColor: '#0f172a' }]}
                      onPress={() => {
                        onClose();
                        navigation.navigate('Trip', { id: t.id, tab: 'selection' });
                      }}
                    >
                      <Text style={s.btnText}>✓ Voir</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={s.btn} disabled={!!busy} onPress={() => add(t)}>
                      {busy === t.id ? <ActivityIndicator size="small" color="#fff" /> : <Text style={s.btnText}>+ Ajouter</Text>}
                    </TouchableOpacity>
                  )}
                </View>
              ))}
              {!trips.length && <Text style={[s.small, { fontSize: 14 }]}>Vous n'avez pas encore de voyage en préparation.</Text>}
              <TouchableOpacity
                style={s.create}
                onPress={() => {
                  onClose();
                  // Nouveau voyage qui contient déjà cette annonce (dates de la recherche en cours).
                  navigation.navigate('Trips', {
                    create: true,
                    propertyId: target?.propertyId ?? undefined,
                    vehicleId: target?.vehicleId ?? undefined,
                    prefill: searchDates.checkIn && searchDates.checkOut ? { checkIn: searchDates.checkIn, checkOut: searchDates.checkOut } : undefined,
                  });
                }}
              >
                <Text style={s.createText}>+ Nouveau voyage avec cette annonce</Text>
              </TouchableOpacity>
              <Text style={[s.small, { textAlign: 'center', marginTop: 8 }]}>
                Vos amis rejoignent le voyage, vous choisissez ensemble et chacun paie sa part.
              </Text>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

/** Bouton « 🌴 Voyage » (connexion demandée si besoin). */
export function AddToTripButton({ target, style, textStyle, label = 'Ajouter au voyage', render }: {
  target: TripTarget;
  style?: object;
  textStyle?: object;
  label?: string;
  /** Contenu du bouton à la place du libellé « 🌴 … ». */
  render?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const navigation = useNavigation<any>();
  return (
    <>
      <TouchableOpacity
        style={style}
        onPress={() => {
          if (!user) {
            navigation.navigate('Auth');
            return;
          }
          setOpen(true);
        }}
      >
        {render ?? <Text style={textStyle}>🌴 {label}</Text>}
      </TouchableOpacity>
      <AddToTripSheet target={open ? target : null} onClose={() => setOpen(false)} />
    </>
  );
}

const s = StyleSheet.create({
  bg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 34, maxHeight: '85%' },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  small: { fontSize: 12, color: '#64748b' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 14, padding: 10 },
  icon: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(46,125,50,0.1)', alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  btn: { backgroundColor: GREEN, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, minWidth: 74, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  create: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#cbd5e1', borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
  createText: { fontWeight: '700', color: '#334155' },
});
