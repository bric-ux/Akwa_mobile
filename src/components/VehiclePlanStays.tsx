import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { listPlanStaysForVehicle, type PlanStayTeaser } from '../services/planVehicles';

type Props = { locationId: string | null; onPick: (propertyId: string) => void };

const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;

/** Fiche voiture avec chauffeur : logements de la ville ; la voiture sera présélectionnée à la réservation. */
export default function VehiclePlanStays({ locationId, onPick }: Props) {
  const [stays, setStays] = useState<PlanStayTeaser[] | null>(null);
  const [city, setCity] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listPlanStaysForVehicle(locationId)
      .then((r) => {
        if (cancelled) return;
        setStays(r.stays);
        setCity(r.cityName);
      })
      .catch(() => !cancelled && setStays([]));
    return () => {
      cancelled = true;
    };
  }, [locationId]);

  if (!stays || stays.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Il vous faut aussi un logement{city ? ` à ${city}` : ''} ?</Text>
      <Text style={styles.desc}>
        Réservez-le avec cette voiture : un seul paiement, seul ou à plusieurs, et la voiture vous attend à l'arrivée.
      </Text>
      <View style={{ gap: 8, marginTop: 12 }}>
        {stays.map((s) => (
          <TouchableOpacity key={s.id} style={styles.row} activeOpacity={0.85} onPress={() => onPick(s.id)}>
            {s.photo ? <Image source={{ uri: s.photo }} style={styles.photo} /> : <View style={[styles.photo, styles.empty]} />}
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>{s.title}</Text>
              <Text style={styles.sub}>
                <Text style={styles.strong}>{fcfa(s.pricePerNight)}</Text> / nuit
                {s.maxGuests ? ` · ${s.maxGuests} voyageurs` : ''}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 24 },
  title: { fontSize: 20, fontWeight: '700', color: '#0f172a', letterSpacing: -0.3 },
  desc: { fontSize: 14, lineHeight: 20, color: '#475569', marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, padding: 8 },
  photo: { width: 76, height: 54, borderRadius: 4 },
  empty: { backgroundColor: '#f1f5f9' },
  name: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  sub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  strong: { fontWeight: '700', color: '#1e293b' },
});
