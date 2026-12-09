import React from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
import { getCommissionRates, type ServiceType } from '../lib/commissions';

/**
 * Sous un champ de prix saisi par l'hôte / le propriétaire : montant qu'il touchera après la
 * commission AkwaHome (10 % résidences et hôtels, 7 % véhicules — voir lib/commissions).
 * Même composant côté site : website/src/components/HostNetPriceHint.tsx.
 */
export function HostNetPriceHint({
  price,
  serviceType,
  unit,
  style,
}: {
  price: string | number | null | undefined;
  serviceType: ServiceType;
  /** ex. « par nuit », « par jour » */
  unit?: string;
  style?: StyleProp<TextStyle>;
}) {
  const amount = Number(String(price ?? '').replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const percent = getCommissionRates(serviceType).hostFeePercent;
  const net = Math.round(amount * (1 - percent / 100));
  return (
    <Text style={[styles.hint, style]}>
      Vous toucherez <Text style={styles.amount}>{net.toLocaleString('fr-FR')} FCFA</Text>
      {unit ? ` ${unit}` : ''} après la commission AkwaHome ({percent} %).
    </Text>
  );
}

const styles = StyleSheet.create({
  hint: { marginTop: 6, marginBottom: 4, fontSize: 12, lineHeight: 17, color: '#64748b' },
  amount: { fontWeight: '600', color: '#0f172a' },
});
