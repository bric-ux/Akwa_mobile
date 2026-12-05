import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { listPlanCarsForProperty, type PlanCarTeaser } from '../services/planVehicles';
import { AddToTripButton } from './trips/AddToTripSheet';

type Props = {
  propertyId: string;
  propertyTitle: string;
  onPick: (vehicleId: string) => void;
};

const GREEN = '#2E7D32';
const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;

/**
 * Fiche logement, section « Venir à plusieurs » (même modèle que le site) :
 * organiser le séjour en groupe, et voitures avec chauffeur de la ville à ajouter à la réservation (Le Plan).
 */
export default function PropertyPlanCars({ propertyId, propertyTitle, onPick }: Props) {
  const [cars, setCars] = useState<PlanCarTeaser[] | null>(null);
  const [city, setCity] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listPlanCarsForProperty(propertyId)
      .then((r) => {
        if (cancelled) return;
        setCars(r.cars);
        setCity(r.cityName);
      })
      .catch(() => !cancelled && setCars([]));
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Venir à plusieurs</Text>

      <AddToTripButton
        target={{ propertyId, title: propertyTitle }}
        style={styles.groupCard}
        render={
          <>
            <View style={styles.groupIcon}>
              <Text style={{ fontSize: 20 }}>🌴</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.groupTitle}>Organiser en groupe</Text>
              <Text style={styles.groupSub}>Invitez vos amis : vous choisissez ensemble et chacun paie sa part.</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
          </>
        }
      />

      {cars && cars.length > 0 ? (
        <>
          <Text style={styles.subTitle}>Une voiture avec chauffeur{city ? ` à ${city}` : ''}</Text>
          <Text style={styles.desc}>Elle vous attend à l'arrivée et reste avec vous jusqu'au départ. Un seul paiement.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingTop: 10 }}>
            {cars.map((c) => (
              <TouchableOpacity key={c.id} style={styles.card} activeOpacity={0.85} onPress={() => onPick(c.id)}>
                {c.photo ? <Image source={{ uri: c.photo }} style={styles.photo} /> : <View style={[styles.photo, styles.empty]} />}
                <View style={{ padding: 10 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {c.title}
                  </Text>
                  <Text style={styles.price}>
                    dès <Text style={styles.priceStrong}>{fcfa(c.pricePerDay)}</Text> / jour
                    {c.seats ? ` · ${c.seats} places` : ''}
                  </Text>
                  <Text style={styles.link}>Ajouter au séjour</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 25 },
  title: { fontSize: 18, fontWeight: 'bold', color: '#2c3e50', marginBottom: 12 },
  groupCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(46,125,50,0.25)',
    backgroundColor: 'rgba(46,125,50,0.06)',
  },
  groupIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  groupTitle: { fontSize: 15, fontWeight: '700', color: GREEN },
  groupSub: { fontSize: 13, lineHeight: 18, color: '#475569', marginTop: 2 },
  subTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginTop: 18 },
  desc: { fontSize: 13, lineHeight: 18, color: '#64748b', marginTop: 3 },
  card: { width: 200, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  photo: { width: '100%', height: 120 },
  empty: { backgroundColor: '#f1f5f9' },
  name: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  price: { fontSize: 13, color: '#475569', marginTop: 2 },
  priceStrong: { fontWeight: '700', color: '#0f172a' },
  link: { fontSize: 13, fontWeight: '600', color: GREEN, marginTop: 8 },
});
