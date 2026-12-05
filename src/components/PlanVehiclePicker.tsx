import React from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { PlanVehicle } from '../services/planVehicles';

type Props = {
  options: PlanVehicle[] | null;
  loading: boolean;
  selectedId: string | null;
  onSelect: (v: PlanVehicle | null) => void;
  checkInLabel: string;
  checkOutLabel: string;
};

const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;

/** « Le Plan » : ajouter une voiture avec chauffeur à la cagnotte du logement. */
export default function PlanVehiclePicker({ options, loading, selectedId, onSelect, checkInLabel, checkOutLabel }: Props) {
  if (!loading && options && options.length === 0) return null;
  return (
    <View style={styles.box}>
      <View style={styles.intro}>
        <Ionicons name="car-sport" size={20} color="#2E7D32" />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Le Plan : ajoutez une voiture avec chauffeur</Text>
          <Text style={styles.text}>
            Pour tout le séjour, du {checkInLabel} au {checkOutLabel} (10 h), jours d'arrivée et de départ compris. Elle
            s'ajoute au total, à payer seul ou à plusieurs. Si le logement ou la voiture est refusé, vous êtes remboursé.
          </Text>
        </View>
      </View>
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="small" color="#2E7D32" />
          <Text style={styles.text}>Recherche des voitures disponibles…</Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <TouchableOpacity style={[styles.row, selectedId === null && styles.rowSelected]} onPress={() => onSelect(null)}>
            <Text style={styles.rowTitle}>Sans voiture</Text>
            {selectedId === null && <Ionicons name="checkmark-circle" size={20} color="#2E7D32" />}
          </TouchableOpacity>
          {(options ?? []).map((v) => {
            const days = Number(v.quote.bookingInsert.rental_days) || 1;
            return (
              <TouchableOpacity key={v.id} style={[styles.row, selectedId === v.id && styles.rowSelected]} onPress={() => onSelect(v)}>
                {v.photo ? (
                  <Image source={{ uri: v.photo }} style={styles.photo} />
                ) : (
                  <View style={[styles.photo, styles.photoEmpty]}>
                    <Ionicons name="car" size={22} color="#999" />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{v.title}</Text>
                  <Text style={styles.rowSub}>
                    Avec chauffeur · {days} jour{days > 1 ? 's' : ''}
                    {v.seats ? ` · ${v.seats} places` : ''}
                    {v.outOfTown ? ' · tarif hors ville' : ''}
                  </Text>
                </View>
                <Text style={styles.price}>+{fcfa(v.quote.totalPrice)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: '#e0e0e0', borderRadius: 10, padding: 14, gap: 10, marginTop: 10 },
  intro: { flexDirection: 'row', gap: 10 },
  title: { fontSize: 15, fontWeight: '700', color: '#111' },
  text: { fontSize: 13, color: '#555', lineHeight: 18, marginTop: 2 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#e5e5e5',
    borderRadius: 8, padding: 8, justifyContent: 'space-between',
  },
  rowSelected: { borderColor: '#2E7D32' },
  rowTitle: { fontSize: 14, fontWeight: '600', color: '#111' },
  rowSub: { fontSize: 12, color: '#666', marginTop: 2 },
  photo: { width: 64, height: 46, borderRadius: 6 },
  photoEmpty: { backgroundColor: '#f2f2f2', alignItems: 'center', justifyContent: 'center' },
  price: { fontSize: 13, fontWeight: '700', color: '#111' },
});
