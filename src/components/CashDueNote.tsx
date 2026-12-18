import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

type Props = {
  total: number;
  /** Reste en espèces (cash_due_amount) ; rien ne s'affiche sans acompte. */
  cashDue: number | null | undefined;
  formatPrice: (n: number) => string;
  kind?: 'property' | 'vehicle';
  /** Côté hôte : montant à encaisser. */
  forHost?: boolean;
  /** Reste déjà encaissé. */
  settled?: boolean;
};

/** Acompte de 20 % : ce qui est payé en ligne et ce qui reste en espèces. */
export default function CashDueNote({ total, cashDue, formatPrice, kind = 'property', forHost, settled }: Props) {
  if (!cashDue || cashDue <= 0) return null;
  const when = kind === 'vehicle' ? 'à la remise du véhicule' : "à l'arrivée";
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Text style={styles.label}>Payé en ligne</Text>
        <Text style={styles.value}>{formatPrice(total - cashDue)}</Text>
      </View>
      <View style={styles.row}>
        <Text style={[styles.label, styles.strong]}>
          {settled ? 'Payé en espèces' : `${forHost ? 'À encaisser' : 'À payer'} en espèces ${when}`}
        </Text>
        <Text style={[styles.value, styles.strong]}>{formatPrice(cashDue)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginVertical: 8, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: '#2E7D32' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginVertical: 2 },
  label: { flex: 1, fontSize: 14, color: '#666' },
  value: { fontSize: 14, color: '#333' },
  strong: { fontWeight: '600', color: '#111' },
});
