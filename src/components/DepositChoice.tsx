import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { cashOnArrival, depositAmount, DEPOSIT_PERCENT, type OnlineMethod } from '../lib/depositPlan';

type Props = {
  total: number;
  method: OnlineMethod;
  onMethodChange: (m: OnlineMethod) => void;
  formatPrice: (n: number) => string;
  kind?: 'property' | 'vehicle' | 'hotel';
  accent?: string;
  disabled?: boolean;
};

/** « Espèces » : 20 % en ligne maintenant, le reste en espèces à l'arrivée. */
export default function DepositChoice({
  total,
  method,
  onMethodChange,
  formatPrice,
  kind = 'property',
  accent = '#2E7D32',
  disabled,
}: Props) {
  const when = kind === 'vehicle' ? 'à la remise du véhicule' : "à l'arrivée";
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Text style={styles.nowLabel}>À payer maintenant ({DEPOSIT_PERCENT} %)</Text>
        <Text style={styles.nowValue}>{formatPrice(depositAmount(total))}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.restLabel}>En espèces {when}</Text>
        <Text style={styles.restValue}>{formatPrice(cashOnArrival(total))}</Text>
      </View>
      <View style={styles.separator} />
      <Text style={styles.methodTitle}>Je paie les {DEPOSIT_PERCENT} % par</Text>
      <View style={styles.methods}>
        {(['wave', 'card'] as const).map((m) => {
          const on = method === m;
          return (
            <TouchableOpacity
              key={m}
              style={[styles.method, on && { borderColor: accent, borderWidth: 2 }]}
              onPress={() => onMethodChange(m)}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.methodText, on && styles.methodTextOn]}>
                {m === 'wave' ? 'Wave' : 'Carte bancaire'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 12, padding: 14, borderWidth: 1, borderColor: '#e5e5e5', borderRadius: 10, backgroundColor: '#fff' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8, gap: 12 },
  nowLabel: { flex: 1, fontSize: 14, fontWeight: '600', color: '#111' },
  nowValue: { fontSize: 16, fontWeight: '700', color: '#111' },
  restLabel: { flex: 1, fontSize: 14, color: '#666' },
  restValue: { fontSize: 15, color: '#444' },
  separator: { height: 1, backgroundColor: '#eee', marginVertical: 6 },
  methodTitle: { fontSize: 14, fontWeight: '600', color: '#111', marginTop: 4, marginBottom: 8 },
  methods: { flexDirection: 'row', gap: 10 },
  method: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
  },
  methodText: { fontSize: 14, fontWeight: '500', color: '#666' },
  methodTextOn: { fontWeight: '700', color: '#111' },
});
