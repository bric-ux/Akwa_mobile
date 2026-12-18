import React from 'react';
import { Linking, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../contexts/LanguageContext';
import { useDirections } from '../hooks/useDirections';
import { canShowDirections, type DirectionsKind } from '../lib/directions';

type Props = {
  kind: DirectionsKind;
  listingId: string | null | undefined;
  status: string | null | undefined;
  endDate: string | null | undefined;
  /** Fiche de réservation : bouton, avec une précision si on ne connaît que le quartier. */
  detailed?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** « S'y rendre » : ouvre l'itinéraire d'une réservation confirmée. */
export default function DirectionsLink({ kind, listingId, status, endDate, detailed = false, style }: Props) {
  const { t } = useLanguage();
  const directions = useDirections(kind, listingId, canShowDirections(status, endDate));
  if (!directions) return null;

  const open = () => {
    Linking.openURL(directions.url).catch((e) => console.warn('Itinéraire:', e));
  };

  if (!detailed) {
    return (
      <TouchableOpacity
        style={[styles.link, style]}
        onPress={open}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="link"
      >
        <Ionicons name="navigate-outline" size={14} color="#0f172a" />
        <Text style={styles.linkText}>{t('bookings.directions')}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={style}>
      <TouchableOpacity style={styles.button} onPress={open} accessibilityRole="link">
        <Ionicons name="navigate" size={16} color="#fff" />
        <Text style={styles.buttonText}>{t('bookings.directions')}</Text>
      </TouchableOpacity>
      {directions.exact ? null : <Text style={styles.note}>{t(`bookings.directionsApprox.${kind}`)}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginTop: 2, marginBottom: 6 },
  linkText: { fontSize: 13, fontWeight: '600', color: '#0f172a', textDecorationLine: 'underline' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0f172a',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  note: { fontSize: 12, color: '#64748b', marginTop: 8, textAlign: 'center' },
});
