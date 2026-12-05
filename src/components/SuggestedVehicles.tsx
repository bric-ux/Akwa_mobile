import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import VehicleCard from './VehicleCard';
import { suggestVehicles } from '../services/planVehicles';
import type { Vehicle } from '../types';

type Props = {
  vehicleId?: string | null;
  locationId: string | null;
  onOpen: (vehicleId: string) => void;
};

/**
 * Fiche voiture : d'autres voitures de la même ville, avec la carte des résultats en plus petit.
 * Même modèle que le site.
 */
export default function SuggestedVehicles({ vehicleId, locationId, onOpen }: Props) {
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setVehicles(null);
    suggestVehicles({ vehicleId, locationId })
      .then((v) => !cancelled && setVehicles(v as unknown as Vehicle[]))
      .catch(() => !cancelled && setVehicles([]));
    return () => {
      cancelled = true;
    };
  }, [vehicleId, locationId]);

  if (!vehicles || vehicles.length === 0) return null;
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Ces véhicules pourraient vous intéresser</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 14, paddingTop: 12, paddingBottom: 14, paddingRight: 4 }}
      >
        {vehicles.map((v) => (
          <VehicleCard key={v.id} vehicle={v} variant="list" compact onPress={() => onOpen(v.id)} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 10, marginBottom: 15 },
  title: { fontSize: 18, fontWeight: 'bold', color: '#2c3e50' },
});
