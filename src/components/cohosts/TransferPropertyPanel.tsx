import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCurrency } from '../../hooks/useCurrency';
import {
  formatStayDates,
  paymentMethodLabel,
  transferErrorMessage,
  transferTitleMatches,
  type TransferStay,
} from '../../hooks/usePropertyTransfers';

export function TransferStays({ title, stays }: { title: string; stays: TransferStay[] }) {
  const { formatPrice } = useCurrency();
  if (stays.length === 0) return null;
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={styles.staysTitle}>{title}</Text>
      <View style={styles.stays}>
        {stays.map((s, i) => (
          <View key={i} style={[styles.stay, i === 0 && { borderTopWidth: 0 }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.stayDates}>{formatStayDates(s)}</Text>
              <Text style={styles.stayMeta}>{paymentMethodLabel(s.payment_method)}</Text>
            </View>
            <Text style={styles.stayAmount}>{formatPrice(s.amount)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Contenu du volet « Co-hôtes » : récapitulatif, puis confirmation en tapant le nom du logement. */
export default function TransferPropertyPanel({
  cohostName,
  propertyTitle,
  loadStays,
  onSubmit,
  onBack,
}: {
  cohostName: string;
  propertyTitle: string;
  loadStays: () => Promise<TransferStay[]>;
  onSubmit: (typedTitle: string) => Promise<void>;
  onBack: () => void;
}) {
  const [stays, setStays] = useState<TransferStay[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadStays()
      .then((s) => !cancelled && setStays(s))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [loadStays]);

  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(typed);
      Alert.alert('Proposition envoyée', `Rien ne change tant que ${cohostName} n’a pas accepté.`);
    } catch (e) {
      Alert.alert(transferErrorMessage(e));
      setBusy(false);
    }
  };

  const ready = !busy && transferTitleMatches(typed, propertyTitle);

  return (
    <>
      <TouchableOpacity
        onPress={() => (confirming ? setConfirming(false) : onBack())}
        disabled={busy}
        style={styles.back}
        hitSlop={8}
      >
        <Ionicons name="arrow-back" size={18} color="#64748b" />
        <Text style={styles.backText}>Retour</Text>
      </TouchableOpacity>

      {confirming ? (
        <>
          <Text style={styles.title}>Confirmer le transfert</Text>
          <Text style={styles.text}>
            Tapez le nom du logement pour confirmer : <Text style={styles.strong}>{propertyTitle}</Text>
          </Text>
          <TextInput
            value={typed}
            onChangeText={setTyped}
            placeholder="Nom du logement"
            placeholderTextColor="#94a3b8"
            accessibilityLabel="Nom du logement"
            autoCorrect={false}
            style={styles.input}
          />
          <TouchableOpacity style={[styles.danger, !ready && { opacity: 0.5 }]} disabled={!ready} onPress={submit}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Transférer et quitter</Text>}
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.title}>Transférer le logement à {cohostName}</Text>
          <Text style={styles.text}>
            {cohostName} devient l’hôte et vous quittez le logement. Pour revenir, il faudra que le nouvel hôte vous invite.
          </Text>
          <ScrollView style={{ maxHeight: 380, marginTop: 10 }}>
            {[
              `Annonce, photos, prix, calendrier, avis et messages passent à ${cohostName}.`,
              'Vous n’avez plus accès au logement ni à ses réservations.',
              'Vos pénalités et commissions déjà dues restent à votre charge.',
            ].map((l) => (
              <View key={l} style={styles.bullet}>
                <Text style={styles.bulletText}>•</Text>
                <Text style={[styles.bulletText, { flex: 1 }]}>{l}</Text>
              </View>
            ))}
            {failed ? (
              <Text style={styles.error}>Impossible de charger les réservations. Fermez puis réessayez.</Text>
            ) : !stays ? (
              <ActivityIndicator color="#64748b" style={{ marginTop: 16 }} />
            ) : (
              <>
                <TransferStays title="Vous gardez" stays={stays.filter((s) => !s.to_new_host)} />
                <TransferStays title={`${cohostName} recevra`} stays={stays.filter((s) => s.to_new_host)} />
                {stays.length > 0 && (
                  <Text style={styles.hint}>
                    Calculé aujourd’hui. Les séjours commencés au jour de l’acceptation restent à vous.
                  </Text>
                )}
              </>
            )}
          </ScrollView>
          <TouchableOpacity
            style={[styles.primary, !stays && { opacity: 0.5 }]}
            disabled={!stays}
            onPress={() => setConfirming(true)}
          >
            <Text style={styles.buttonText}>Continuer</Text>
          </TouchableOpacity>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 8, alignSelf: 'flex-start' },
  backText: { fontSize: 14, color: '#64748b' },
  title: { fontSize: 18, fontWeight: '600', color: '#0f172a' },
  text: { fontSize: 13, color: '#64748b', marginTop: 6, lineHeight: 18 },
  strong: { fontWeight: '600', color: '#0f172a' },
  bullet: { flexDirection: 'row', gap: 8, marginTop: 6 },
  bulletText: { fontSize: 14, color: '#475569', lineHeight: 20 },
  error: { fontSize: 13, color: '#b91c1c', marginTop: 14 },
  hint: { fontSize: 12, color: '#64748b', marginTop: 10, lineHeight: 17 },
  staysTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginBottom: 6 },
  stays: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10 },
  stay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  stayDates: { fontSize: 14, color: '#0f172a' },
  stayMeta: { fontSize: 12, color: '#64748b', marginTop: 1 },
  stayAmount: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  input: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: '#0f172a',
    marginTop: 14,
  },
  primary: { backgroundColor: '#0f172a', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
  danger: { backgroundColor: '#dc2626', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
