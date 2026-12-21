import React, { useCallback, useState } from 'react';
import { Alert, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../services/AuthContext';
import { transferErrorMessage, useMyTransfers, type PropertyTransfer } from '../../hooks/usePropertyTransfers';
import IdentityUpload from '../IdentityUpload';
import { TransferStays } from './TransferPropertyPanel';

/** Haut de « Propriétés » : logement qu'on me propose de reprendre, ou que j'ai quitté récemment. */
export default function TransferInbox({ onChanged }: { onChanged: () => void }) {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const { transfers, refresh, respond } = useMyTransfers();
  const [busy, setBusy] = useState(false);
  const [uploadFor, setUploadFor] = useState<string | null>(null);

  // Au retour de « Informations de paiement », la liste « Avant d'accepter » doit être à jour.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  if (transfers.length === 0) return null;

  const answer = async (t: PropertyTransfer, accept: boolean) => {
    setBusy(true);
    try {
      await respond(t.id, accept);
      Alert.alert(accept ? 'Vous êtes maintenant l’hôte de ce logement' : 'Proposition refusée');
    } catch (e) {
      Alert.alert(transferErrorMessage(e));
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const step = (done: boolean, label: string, action?: { label: string; onPress: () => void }) => (
    <View style={styles.step}>
      <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={done ? '#059669' : '#94a3b8'} />
      <Text style={styles.stepText}>{label}</Text>
      {!done && action && (
        <TouchableOpacity onPress={action.onPress} hitSlop={10}>
          <Text style={styles.link}>{action.label}</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={{ paddingBottom: 8 }}>
      {transfers.map((t) => {
        const other = t.other_first_name || 'L’hôte';
        const blocked = busy || !t.identity_ok || !t.payment_ok;
        return (
          <View key={t.id} style={styles.card}>
            <View style={styles.row}>
              {t.property_photo ? (
                <Image source={{ uri: t.property_photo }} style={styles.thumb} />
              ) : (
                <View style={[styles.thumb, { backgroundColor: '#f1f5f9' }]} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.title}>
                  {t.direction === 'incoming' ? 'Devenir l’hôte de ce logement ?' : `Vous avez quitté « ${t.property_title} »`}
                </Text>
                <Text style={styles.meta}>
                  {t.direction === 'incoming'
                    ? `${other} vous transfère « ${t.property_title} »`
                    : `Nouvel hôte : ${t.other_first_name || '—'}`}
                </Text>
              </View>
            </View>

            {t.direction === 'left' ? (
              <>
                <Text style={styles.text}>
                  Vos séjours déjà commencés vous restent dus. Pour revenir, demandez au nouvel hôte de vous inviter comme co-hôte.
                </Text>
                <View style={styles.actions}>
                  <TouchableOpacity style={styles.btn} onPress={() => navigation.navigate('HostPayoutsTab')}>
                    <Text style={styles.btnText}>Voir mes versements</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.text}>
                  Vous gérerez l’annonce, les prix et les voyageurs. {other} quittera le logement.
                </Text>
                <TransferStays title="Vos prochains séjours" stays={t.stays.filter((s) => s.to_new_host)} />
                <Text style={styles.subtitle}>Avant d’accepter</Text>
                {step(
                  t.identity_ok,
                  t.identity_ok
                    ? 'Identité vérifiée'
                    : t.identity_pending
                      ? 'Pièce d’identité en cours de vérification'
                      : 'Faire vérifier votre identité',
                  t.identity_pending ? undefined : { label: 'Envoyer', onPress: () => setUploadFor(uploadFor ? null : t.id) },
                )}
                {uploadFor === t.id && user && !t.identity_ok && !t.identity_pending && (
                  <IdentityUpload
                    userId={user.id}
                    onUploadSuccess={() => {
                      setUploadFor(null);
                      refresh();
                    }}
                  />
                )}
                {step(t.payment_ok, t.payment_ok ? 'Informations de paiement renseignées' : 'Renseigner vos informations de paiement', {
                  label: 'Renseigner',
                  onPress: () => navigation.navigate('HostPaymentInfo'),
                })}
                <View style={styles.actions}>
                  <TouchableOpacity style={styles.btn} disabled={busy} onPress={() => answer(t, false)}>
                    <Text style={styles.btnText}>Refuser</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.btn, styles.btnDark, blocked && { opacity: 0.5 }]}
                    disabled={blocked}
                    onPress={() => answer(t, true)}
                  >
                    <Text style={[styles.btnText, { color: '#fff' }]}>Devenir l’hôte</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 12, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 52, height: 52, borderRadius: 8 },
  title: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  meta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  text: { fontSize: 13, color: '#475569', lineHeight: 19, marginTop: 12 },
  subtitle: { fontSize: 14, fontWeight: '600', color: '#0f172a', marginTop: 14 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  stepText: { flex: 1, fontSize: 14, color: '#0f172a' },
  link: { fontSize: 14, fontWeight: '600', color: '#0f172a', textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 16 },
  btn: { flex: 1, borderRadius: 8, paddingVertical: 11, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  btnDark: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  btnText: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
});
