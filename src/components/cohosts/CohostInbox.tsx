import React, { useState } from 'react';
import { Alert, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { COHOST_ROLE_LABEL, cohostErrorMessage, useMyCohosting } from '../../hooks/useCohosts';

/**
 * Haut de « Propriétés » : invitations de co-hôte reçues et logements co-gérés.
 * Ne rend rien si l'utilisateur n'a ni invitation ni co-gestion.
 */
export default function CohostInbox() {
  const navigation = useNavigation<any>();
  const { invitations, cohosted, hasPaymentInfo, loading, respond } = useMyCohosting();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (loading || (invitations.length === 0 && cohosted.length === 0)) return null;

  const answer = async (id: string, accept: boolean) => {
    setBusyId(id);
    try {
      await respond(id, accept);
      Alert.alert(accept ? 'Vous êtes maintenant co-hôte' : 'Invitation refusée');
    } catch (e) {
      Alert.alert(cohostErrorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const thumb = (url: string | null) =>
    url ? <Image source={{ uri: url }} style={styles.thumb} /> : <View style={[styles.thumb, { backgroundColor: '#f1f5f9' }]} />;

  return (
    <View style={styles.wrap}>
      {invitations.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Invitations de co-hôte</Text>
          {invitations.map((inv) => (
            <View key={inv.id} style={styles.card}>
              <View style={styles.cardRow}>
                {thumb(inv.property_photo)}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {inv.property_title}
                  </Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {inv.host_first_name || 'Un hôte'} vous invite · {COHOST_ROLE_LABEL[inv.role]}
                  </Text>
                </View>
              </View>
              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.btn, styles.btnOutline]}
                  disabled={busyId === inv.id}
                  onPress={() => answer(inv.id, false)}
                >
                  <Text style={styles.btnOutlineText}>Refuser</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btn, styles.btnDark, busyId === inv.id && { opacity: 0.5 }]}
                  disabled={busyId === inv.id}
                  onPress={() => answer(inv.id, true)}
                >
                  <Text style={styles.btnDarkText}>Accepter</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      )}

      {cohosted.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Logements que je co-gère</Text>
          {cohosted.map((c) => (
            <View key={c.cohost_id} style={styles.card}>
              <TouchableOpacity
                style={styles.cardRow}
                onPress={() => navigation.navigate('PropertyDetails', { propertyId: c.property_id })}
              >
                {thumb(c.property_photo)}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {c.property_title}
                  </Text>
                  <Text style={styles.cardMeta} numberOfLines={1}>
                    Hôte : {c.host_first_name || '—'} · {COHOST_ROLE_LABEL[c.role]}
                  </Text>
                </View>
              </TouchableOpacity>
              {c.receives_payout && (
                <TouchableOpacity
                  disabled={hasPaymentInfo}
                  onPress={() => navigation.navigate('HostPaymentInfo')}
                  style={[styles.payoutNote, !hasPaymentInfo && styles.payoutNoteWarn]}
                >
                  <Text style={[styles.payoutNoteText, !hasPaymentInfo && styles.payoutNoteWarnText]}>
                    {hasPaymentInfo
                      ? 'Vous recevez les versements de ce logement.'
                      : 'Vous recevez les versements de ce logement : renseignez vos informations de paiement, sinon ils iront à l’hôte.'}
                  </Text>
                </TouchableOpacity>
              )}
              {c.role === 'full' && (
                <TouchableOpacity
                  style={[styles.btn, styles.btnDark, styles.btnRow, { marginTop: 12 }]}
                  onPress={() => navigation.navigate('PropertyManagement', { propertyId: c.property_id })}
                >
                  <Ionicons name="settings-outline" size={15} color="#fff" />
                  <Text style={styles.btnDarkText}>Gérer l’annonce</Text>
                </TouchableOpacity>
              )}
              <View style={[styles.actions, c.role === 'full' && { marginTop: 8 }]}>
                <TouchableOpacity
                  style={[styles.btn, styles.btnOutline, styles.btnRow]}
                  onPress={() => navigation.navigate('PropertyCalendar', { propertyId: c.property_id })}
                >
                  <Ionicons name="calendar-outline" size={15} color="#3498db" />
                  <Text style={styles.btnSmallText}>Calendrier</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btn, styles.btnOutline, styles.btnRow]}
                  onPress={() => navigation.navigate('HostBookingsTab')}
                >
                  <Ionicons name="receipt-outline" size={15} color="#2E7D32" />
                  <Text style={styles.btnSmallText}>Réservations</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btn, styles.btnOutline, styles.btnRow]}
                  onPress={() => navigation.navigate('HostMessagingTab')}
                >
                  <Ionicons name="chatbubble-outline" size={15} color="#e67e22" />
                  <Text style={styles.btnSmallText}>Messages</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: 8 },
  section: { marginBottom: 16 },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: '#0f172a', marginBottom: 10 },
  card: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 52, height: 52, borderRadius: 8 },
  cardTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  cardMeta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  btn: { flex: 1, borderRadius: 8, paddingVertical: 10, alignItems: 'center' },
  btnOutline: { borderWidth: 1, borderColor: '#e2e8f0' },
  btnOutlineText: { color: '#0f172a', fontSize: 14, fontWeight: '500' },
  btnDark: { backgroundColor: '#0f172a' },
  payoutNote: { marginTop: 12, borderRadius: 8, backgroundColor: '#f8fafc', paddingHorizontal: 12, paddingVertical: 8 },
  payoutNoteWarn: { backgroundColor: '#fffbeb' },
  payoutNoteText: { fontSize: 12, color: '#475569' },
  payoutNoteWarnText: { color: '#92400e', textDecorationLine: 'underline' },
  btnRow: { flexDirection: 'row', justifyContent: 'center', gap: 5 },
  btnSmallText: { color: '#0f172a', fontSize: 12, fontWeight: '500' },
  btnDarkText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
