import React from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  GROUP_MAX_SHARES,
  GROUP_MIN_SHARE,
  equalShares,
  groupSharesError,
  type GroupPayMethod,
  type GroupShareInput,
} from '../services/groupPaymentService';

type Props = {
  total: number;
  shares: GroupShareInput[];
  onChange: (shares: GroupShareInput[]) => void;
  /** Moyen de paiement de sa propre part (les amis choisissent le leur). */
  method?: GroupPayMethod;
  onMethodChange?: (m: GroupPayMethod) => void;
  kind?: 'property' | 'vehicle';
};

const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;

export default function GroupSharesEditor({ total, shares, onChange, method, onMethodChange, kind = 'property' }: Props) {
  const who = kind === 'vehicle' ? 'le propriétaire' : "l'hôte";
  const error = groupSharesError(total, shares);
  const setCount = (n: number) => onChange(equalShares(total, n, shares));
  const update = (i: number, patch: Partial<GroupShareInput>) =>
    onChange(shares.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const canAdd = shares.length < GROUP_MAX_SHARES && Math.floor(total / (shares.length + 1)) >= GROUP_MIN_SHARE;

  return (
    <View style={styles.box}>
      <View style={styles.intro}>
        <Ionicons name="people" size={20} color="#2E7D32" />
        <Text style={styles.introText}>
          Vous payez votre part maintenant, puis vous partagez un lien à vos amis. Chacun paie sa part par Wave ou par
          carte, sans créer de compte. Quand tout est payé (sous 24 h), la demande part chez {who}. Si la cagnotte
          n'est pas complète ou si {who} refuse, chacun est remboursé. Les dates ne sont bloquées que 10 minutes
          tant que votre part n'est pas payée.
        </Text>
      </View>

      <View style={styles.countRow}>
        <Text style={styles.countLabel}>Nombre de participants</Text>
        <View style={styles.stepper}>
          <TouchableOpacity
            style={[styles.stepBtn, shares.length <= 2 && styles.stepBtnDisabled]}
            onPress={() => setCount(shares.length - 1)}
            disabled={shares.length <= 2}
          >
            <Ionicons name="remove" size={18} color="#333" />
          </TouchableOpacity>
          <Text style={styles.countValue}>{shares.length}</Text>
          <TouchableOpacity
            style={[styles.stepBtn, !canAdd && styles.stepBtnDisabled]}
            onPress={() => setCount(shares.length + 1)}
            disabled={!canAdd}
          >
            <Ionicons name="add" size={18} color="#333" />
          </TouchableOpacity>
        </View>
      </View>

      {shares.map((s, i) => (
        <View key={i} style={styles.shareRow}>
          <TextInput
            style={[styles.input, styles.labelInput, i === 0 && styles.inputDisabled]}
            value={s.label}
            editable={i !== 0}
            onChangeText={(v) => update(i, { label: v.slice(0, 60) })}
            placeholder={i === 0 ? 'Moi' : `Ami ${i} (facultatif)`}
            placeholderTextColor="#999"
          />
          <View style={styles.amountWrap}>
            <TextInput
              style={[styles.input, styles.amountInput, s.amount < GROUP_MIN_SHARE && styles.inputError]}
              value={s.amount ? String(s.amount) : ''}
              keyboardType="number-pad"
              onChangeText={(v) => update(i, { amount: Math.round(Number(v.replace(/\D/g, '')) || 0) })}
            />
            <Text style={styles.amountUnit}>FCFA</Text>
          </View>
        </View>
      ))}

      <View style={styles.footerRow}>
        <TouchableOpacity onPress={() => setCount(shares.length)}>
          <Text style={styles.link}>Répartir à parts égales</Text>
        </TouchableOpacity>
        <Text style={styles.total}>Total : {fcfa(total)}</Text>
      </View>
      {error && <Text style={styles.error}>{error}</Text>}

      {onMethodChange && (
        <View style={{ borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 10, gap: 8 }}>
          <Text style={styles.countLabel}>Je paie ma part par</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {(['wave', 'card'] as const).map((m) => (
              <TouchableOpacity
                key={m}
                onPress={() => onMethodChange(m)}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: method === m ? '#2E7D32' : '#ddd',
                  borderRadius: 8,
                  paddingVertical: 10,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: method === m ? '700' : '500', color: method === m ? '#111' : '#666' }}>
                  {m === 'wave' ? 'Wave' : 'Carte bancaire'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: '#e0e0e0', borderRadius: 10, padding: 14, gap: 10, marginTop: 10 },
  intro: { flexDirection: 'row', gap: 10 },
  introText: { flex: 1, fontSize: 13, color: '#555', lineHeight: 18 },
  countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  countLabel: { fontSize: 15, fontWeight: '600', color: '#222' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: '#ccc', alignItems: 'center', justifyContent: 'center' },
  stepBtnDisabled: { opacity: 0.35 },
  countValue: { fontSize: 16, fontWeight: '700', minWidth: 20, textAlign: 'center' },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 8, paddingHorizontal: 10, height: 42, fontSize: 15, color: '#222' },
  inputDisabled: { backgroundColor: '#f5f5f5' },
  inputError: { borderColor: '#e53935' },
  labelInput: { flex: 1 },
  amountWrap: { width: 140, justifyContent: 'center' },
  amountInput: { textAlign: 'right', paddingRight: 48 },
  amountUnit: { position: 'absolute', right: 10, fontSize: 12, color: '#777' },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { color: '#2E7D32', textDecorationLine: 'underline', fontSize: 13 },
  total: { fontSize: 13, color: '#555' },
  error: { color: '#e53935', fontSize: 13 },
});
