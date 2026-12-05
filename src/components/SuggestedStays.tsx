import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import PropertyCard from './PropertyCard';
import { suggestStays, type PlanStay } from '../services/planBuilder';
import type { Property } from '../types';

type Props = {
  /** Logement à exclure (fiche logement) ; absent sur une fiche voiture. */
  propertyId?: string | null;
  locationId: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  guests?: number | null;
  onOpen: (propertyId: string) => void;
};

/**
 * Bas de fiche logement, sous « Où vous dormirez » : d'autres logements de la ville selon la recherche
 * (voyageurs, et libres aux dates). Même carte que la page de résultats, en plus petit. Même modèle que le site.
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
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 14, paddingTop: 12, paddingBottom: 14, paddingRight: 4 }}
      >
        {stays.map((s) => (
          <PropertyCard
            key={s.id}
            compact
            variant="list"
            property={{ ...(s.raw ?? {}), id: s.id, title: s.title } as unknown as Property}
            onPress={() => onOpen(s.id)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10, marginBottom: 15 },
  title: { fontSize: 18, fontWeight: 'bold', color: '#2c3e50' },
  desc: { fontSize: 13, lineHeight: 18, color: '#64748b', marginTop: 3 },
});
