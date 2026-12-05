import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { listPlanCarsForProperty, type PlanCarTeaser } from '../services/planVehicles';

type Props = { propertyId: string; onPick: (vehicleId: string) => void };

const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;

/** Fiche logement : voitures avec chauffeur de la ville, à ajouter à la réservation (Le Plan). */
export default function PropertyPlanCars({ propertyId, onPick }: Props) {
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

  if (!cars || cars.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Une voiture avec chauffeur pour le séjour{city ? ` à ${city}` : ''}</Text>
      <Text style={styles.desc}>
        Ajoutez-la à votre réservation : elle vous attend le jour de l'arrivée, avec son chauffeur, jusqu'au départ. Un
        seul paiement, seul ou à plusieurs.
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingTop: 12 }}>
        {cars.map((c) => (
          <TouchableOpacity key={c.id} style={styles.card} activeOpacity={0.85} onPress={() => onPick(c.id)}>
            {c.photo ? <Image source={{ uri: c.photo }} style={styles.photo} /> : <View style={[styles.photo, styles.empty]} />}
            <View style={{ padding: 10 }}>
              <Text style={styles.name} numberOfLines={1}>{c.title}</Text>
              <Text style={styles.price}>
                dès <Text style={styles.priceStrong}>{fcfa(c.pricePerDay)}</Text> / jour
                {c.seats ? ` · ${c.seats} places` : ''}
              </Text>
              <Text style={styles.link}>Réserver avec ce logement</Text>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 25 },
  title: { fontSize: 18, fontWeight: 'bold', color: '#2c3e50' },
  desc: { fontSize: 14, lineHeight: 20, color: '#555', marginTop: 6 },
  card: { width: 200, borderWidth: 1, borderColor: '#e5e5e5', borderRadius: 8, overflow: 'hidden', backgroundColor: '#fff' },
  photo: { width: '100%', height: 120 },
  empty: { backgroundColor: '#f2f2f2' },
  name: { fontSize: 14, fontWeight: '600', color: '#111' },
  price: { fontSize: 13, color: '#555', marginTop: 2 },
  priceStrong: { fontWeight: '700', color: '#111' },
  link: { fontSize: 13, fontWeight: '600', color: '#2E7D32', marginTop: 8 },
});
