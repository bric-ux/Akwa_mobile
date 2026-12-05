import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { suggestStays, type PlanStay } from '../services/planBuilder';

type Props = {
  propertyId: string;
  locationId: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  guests?: number | null;
  onOpen: (propertyId: string) => void;
};

const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;

/**
 * Bas de fiche logement, sous « Où vous dormirez » : d'autres logements de la ville selon la recherche
 * (voyageurs, et libres aux dates avec le prix du séjour). Même modèle que le site.
 */
export default function SuggestedStays({ propertyId, locationId, checkIn, checkOut, guests, onOpen }: Props) {
  const [stays, setStays] = useState<PlanStay[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStays(null);
    suggestStays({ propertyId, locationId, checkIn, checkOut, guests })
      .then((s) => !cancelled && setStays(s))
      .catch(() => !cancelled && setStays([]));
    return () => {
      cancelled = true;
    };
  }, [propertyId, locationId, checkIn, checkOut, guests]);

  if (!stays || stays.length === 0) return null;
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Ces logements pourraient vous intéresser</Text>
      {checkIn && checkOut ? (
        <Text style={styles.desc}>
          Libres à vos dates{guests ? `, pour ${guests} voyageur${guests > 1 ? 's' : ''}` : ''}.
        </Text>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingTop: 10 }}>
        {stays.map((s) => (
          <TouchableOpacity key={s.id} style={styles.card} activeOpacity={0.85} onPress={() => onOpen(s.id)}>
            {s.photos[0] ? <Image source={{ uri: s.photos[0] }} style={styles.photo} /> : <View style={[styles.photo, styles.empty]} />}
            <View style={{ padding: 10 }}>
              <Text style={styles.name} numberOfLines={1}>
                {s.title}
              </Text>
              <View style={styles.metaRow}>
                <Text style={styles.meta} numberOfLines={1}>
                  {[s.locationLabel, `${s.maxGuests} pers.`].filter(Boolean).join(' · ')}
                </Text>
                {s.rating ? (
                  <View style={styles.rating}>
                    <Ionicons name="star" size={11} color="#0f172a" />
                    <Text style={styles.meta}>{Number(s.rating).toFixed(1)}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.price}>
                {s.nights > 0 ? (
                  <>
                    <Text style={styles.priceStrong}>{fcfa(s.total)}</Text> pour {s.nights} nuit{s.nights > 1 ? 's' : ''}
                  </>
                ) : (
                  <>
                    dès <Text style={styles.priceStrong}>{fcfa(s.total)}</Text> / nuit
                  </>
                )}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10, marginBottom: 25 },
  title: { fontSize: 18, fontWeight: 'bold', color: '#2c3e50' },
  desc: { fontSize: 13, lineHeight: 18, color: '#64748b', marginTop: 3 },
  card: { width: 200, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  photo: { width: '100%', height: 120 },
  empty: { backgroundColor: '#f1f5f9' },
  name: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  meta: { fontSize: 12, color: '#64748b', flexShrink: 1 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  price: { fontSize: 13, color: '#475569', marginTop: 6 },
  priceStrong: { fontWeight: '700', color: '#0f172a' },
});
