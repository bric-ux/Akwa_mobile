import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  COHOST_ROLE_DESCRIPTION,
  COHOST_ROLE_LABEL,
  cohostErrorMessage,
  usePropertyCohosts,
  type CohostRole,
  type OwnerCohost,
} from '../../hooks/useCohosts';
import { transferErrorMessage, useOutgoingTransfer } from '../../hooks/usePropertyTransfers';
import TransferPropertyPanel from './TransferPropertyPanel';

const ROLES: CohostRole[] = ['calendar_messages', 'full'];

const displayName = (c: OwnerCohost) =>
  [c.cohost_first_name, c.cohost_last_name].filter(Boolean).join(' ').trim() || c.invited_email;

const shortName = (c: OwnerCohost) => c.cohost_first_name?.trim() || displayName(c);

function RolePicker({ value, onChange }: { value: CohostRole | null; onChange: (r: CohostRole) => void }) {
  return (
    <View style={{ gap: 8 }}>
      {ROLES.map((r) => (
        <TouchableOpacity
          key={r}
          onPress={() => onChange(r)}
          style={[styles.roleOption, value === r && styles.roleOptionActive]}
          accessibilityRole="radio"
          accessibilityState={{ checked: value === r }}
        >
          <Text style={styles.roleTitle}>{COHOST_ROLE_LABEL[r]}</Text>
          <Text style={styles.roleText}>{COHOST_ROLE_DESCRIPTION[r]}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Gestion d'un logement : co-hôtes (visible uniquement par l'hôte principal). */
export default function PropertyCohostsSection({
  propertyId,
  propertyTitle,
  hostId,
}: {
  propertyId: string;
  propertyTitle: string;
  hostId: string;
}) {
  const { cohosts, loading, invite, changeRole, revoke, resend, payoutRecipientId, setPayoutRecipient } =
    usePropertyCohosts(propertyId);
  const transfer = useOutgoingTransfer(propertyId);
  const [actionsFor, setActionsFor] = useState<OwnerCohost | null>(null);
  const [transferTo, setTransferTo] = useState<OwnerCohost | null>(null);
  const pendingCohost = cohosts.find((c) => c.id === transfer.pending?.cohost_id);
  const cancelTransfer = async () => {
    if (!transfer.pending) return;
    try {
      await transfer.cancel(transfer.pending.id);
      Alert.alert('Transfert annulé', 'Vous restez l’hôte de ce logement.');
    } catch (e) {
      Alert.alert(transferErrorMessage(e));
    }
  };
  const [payoutBusy, setPayoutBusy] = useState(false);
  const acceptedCohosts = cohosts.filter((c) => c.status === 'accepted');
  const choosePayout = async (cohostId: string | null) => {
    if (cohostId === payoutRecipientId) return;
    setPayoutBusy(true);
    try {
      await setPayoutRecipient(cohostId);
      Alert.alert('Destinataire des versements mis à jour', 'S’applique aux prochains paiements reçus.');
    } catch (e) {
      Alert.alert(cohostErrorMessage(e));
    } finally {
      setPayoutBusy(false);
    }
  };
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<CohostRole | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [roleEdit, setRoleEdit] = useState<OwnerCohost | null>(null);
  const [roleEditValue, setRoleEditValue] = useState<CohostRole>('calendar_messages');

  const resetInvite = () => {
    setInviteOpen(false);
    setTransferTo(null);
    setActionsFor(null);
    setEmail('');
    setRole(null);
  };

  const submitInvite = async () => {
    if (!role) return;
    const value = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      Alert.alert('Adresse email invalide');
      return;
    }
    setBusy(true);
    try {
      await invite(value, role, hostId);
      resetInvite();
      Alert.alert('Invitation envoyée', `Un email a été envoyé à ${value}.`);
    } catch (e) {
      const msg = String((e as any)?.message || '');
      if (msg === 'email_failed' || msg === 'email_not_configured') {
        resetInvite();
        Alert.alert('Invitation créée, email non parti', 'Utilisez « Renvoyer l’invitation » dans quelques minutes.');
      } else {
        Alert.alert(cohostErrorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  };

  // Liste dans le volet plutôt qu'une alerte : Android n'affiche que 3 boutons par alerte.
  const actionsOf = (c: OwnerCohost) => {
    const buttons: { text: string; destructive?: boolean; onPress: () => void }[] = [
      {
        text: 'Changer le niveau',
        onPress: () => {
          setRoleEditValue(c.role);
          setRoleEdit(c);
        },
      },
    ];
    if (c.status === 'pending') {
      buttons.push({
        text: 'Renvoyer l’invitation',
        onPress: async () => {
          try {
            await resend(c.id);
            Alert.alert('Invitation renvoyée', c.invited_email);
          } catch (e) {
            Alert.alert(cohostErrorMessage(e));
          }
        },
      });
    }
    if (c.status === 'accepted' && !transfer.pending) {
      buttons.push({ text: 'Transférer le logement et quitter', onPress: () => setTransferTo(c) });
    }
    buttons.push({
      text: c.status === 'pending' ? 'Annuler l’invitation' : 'Retirer ce co-hôte',
      destructive: true,
      onPress: () =>
        Alert.alert(
          c.status === 'pending' ? 'Annuler l’invitation ?' : 'Retirer ce co-hôte ?',
          c.status === 'pending'
            ? `Le lien envoyé à ${c.invited_email} ne fonctionnera plus.`
            : `${displayName(c)} n’aura plus accès à ce logement.`,
          [
            { text: 'Garder', style: 'cancel' },
            {
              text: c.status === 'pending' ? 'Annuler l’invitation' : 'Retirer',
              style: 'destructive',
              onPress: async () => {
                try {
                  await revoke(c.id);
                } catch (e) {
                  Alert.alert(cohostErrorMessage(e));
                }
              },
            },
          ],
        ),
    });
    return buttons;
  };

  const saveRole = async () => {
    if (!roleEdit) return;
    setBusy(true);
    try {
      await changeRole(roleEdit.id, roleEditValue);
      setRoleEdit(null);
    } catch (e) {
      Alert.alert(cohostErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const active = cohosts.filter((c) => c.status === 'accepted').length;
  const pending = cohosts.filter((c) => c.status === 'pending').length;
  const summary = loading
    ? ''
    : cohosts.length === 0
      ? 'Aucun'
      : [active ? `${active} actif${active > 1 ? 's' : ''}` : '', pending ? `${pending} en attente` : '']
          .filter(Boolean)
          .join(' · ');

  const closeManage = () => {
    if (busy) return;
    setManageOpen(false);
    resetInvite();
  };

  return (
    <>
      <TouchableOpacity style={styles.entryRow} onPress={() => { setManageOpen(true); transfer.refresh(); }} activeOpacity={0.7}>
        <Ionicons name="people-outline" size={22} color="#16a085" />
        <Text style={styles.entryLabel}>Co-hôtes</Text>
        <Text style={styles.entrySummary}>{summary}</Text>
        <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
      </TouchableOpacity>

      <Modal visible={manageOpen} animationType="slide" transparent onRequestClose={closeManage}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={closeManage} />
          <View style={styles.sheet}>
            <View style={styles.grabber} />
            {transferTo ? (
              <TransferPropertyPanel
                cohostName={shortName(transferTo)}
                propertyTitle={propertyTitle}
                loadStays={transfer.preview}
                onSubmit={async (typed) => {
                  await transfer.propose(transferTo.id, typed);
                  setTransferTo(null);
                }}
                onBack={() => setTransferTo(null)}
              />
            ) : actionsFor ? (
              <>
                <TouchableOpacity onPress={() => setActionsFor(null)} style={styles.back} hitSlop={8}>
                  <Ionicons name="arrow-back" size={18} color="#64748b" />
                  <Text style={styles.backText}>Retour</Text>
                </TouchableOpacity>
                <Text style={[styles.sheetTitle, { marginBottom: 8 }]}>{displayName(actionsFor)}</Text>
                {actionsOf(actionsFor).map((a) => (
                  <TouchableOpacity
                    key={a.text}
                    style={styles.action}
                    onPress={() => {
                      setActionsFor(null);
                      a.onPress();
                    }}
                  >
                    <Text style={[styles.actionText, a.destructive && { color: '#dc2626' }]}>{a.text}</Text>
                  </TouchableOpacity>
                ))}
              </>
            ) : !inviteOpen ? (
              <>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>Co-hôtes</Text>
                  <TouchableOpacity onPress={closeManage} hitSlop={10}>
                    <Ionicons name="close" size={22} color="#64748b" />
                  </TouchableOpacity>
                </View>
                <Text style={styles.sheetText}>Confiez la gestion de ce logement à une personne de confiance.</Text>

                {transfer.pending && (
                  <View style={styles.transferNote}>
                    <Text style={styles.transferTitle}>
                      Transfert en attente{pendingCohost ? ` de la réponse de ${shortName(pendingCohost)}` : ''}
                    </Text>
                    <Text style={styles.transferText}>Vous restez l’hôte tant que la proposition n’est pas acceptée.</Text>
                    <TouchableOpacity onPress={cancelTransfer} hitSlop={8}>
                      <Text style={styles.transferCancel}>Annuler la proposition</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {!loading && cohosts.length === 0 && (
                  <View style={styles.empty}>
                    <Text style={styles.emptyText}>Aucun co-hôte pour le moment.</Text>
                  </View>
                )}

                {cohosts.length > 0 && (
                  <ScrollView style={{ maxHeight: 320, marginTop: 8 }}>
                    {cohosts.map((c, i) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.row, i === 0 && { borderTopWidth: 0 }]}
                        onPress={() => setActionsFor(c)}
                      >
                        {c.cohost_avatar_url ? (
                          <Image source={{ uri: c.cohost_avatar_url }} style={styles.avatar} />
                        ) : (
                          <View style={[styles.avatar, styles.avatarFallback]}>
                            <Text style={styles.avatarLetter}>{displayName(c).charAt(0).toUpperCase()}</Text>
                          </View>
                        )}
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.rowName} numberOfLines={1}>
                            {displayName(c)}
                          </Text>
                          <Text style={styles.rowMeta} numberOfLines={1}>
                            {c.status === 'pending' ? 'En attente · ' : ''}
                            {COHOST_ROLE_LABEL[c.role]}
                          </Text>
                        </View>
                        <Ionicons name="ellipsis-horizontal" size={18} color="#64748b" />
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}

                {acceptedCohosts.length > 0 && (
                  <View style={styles.payoutBox}>
                    <Text style={styles.payoutTitle}>Qui reçoit les versements ?</Text>
                    <Text style={styles.payoutText}>
                      Versés sur le numéro ou le RIB que la personne a renseigné. Prochains paiements uniquement.
                    </Text>
                    {[
                      { id: null as string | null, label: 'Moi (hôte principal)' },
                      ...acceptedCohosts.map((c) => ({ id: c.id as string | null, label: displayName(c) })),
                    ].map((o) => {
                      const on = payoutRecipientId === o.id;
                      return (
                        <TouchableOpacity
                          key={o.id ?? 'host'}
                          style={[styles.payoutOption, on && styles.roleOptionActive]}
                          disabled={payoutBusy}
                          onPress={() => choosePayout(o.id)}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: on }}
                        >
                          <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioDot} /> : null}</View>
                          <Text style={styles.payoutLabel} numberOfLines={1}>
                            {o.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                <TouchableOpacity style={styles.primary} onPress={() => setInviteOpen(true)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="person-add-outline" size={18} color="#fff" />
                    <Text style={styles.primaryText}>Inviter un co-hôte</Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity onPress={resetInvite} disabled={busy} style={styles.back} hitSlop={8}>
                  <Ionicons name="arrow-back" size={18} color="#64748b" />
                  <Text style={styles.backText}>Retour</Text>
                </TouchableOpacity>
                <Text style={styles.sheetTitle}>Inviter un co-hôte</Text>
                <Text style={styles.sheetText}>
                  La personne reçoit un email pour accepter avec son compte AkwaHome. Vous pourrez la retirer à tout moment.
                </Text>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="nom@exemple.com"
                  placeholderTextColor="#94a3b8"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.input}
                />
                <Text style={styles.label}>Niveau</Text>
                <RolePicker value={role} onChange={setRole} />
                <TouchableOpacity
                  style={[styles.primary, (busy || !email.trim() || !role) && { opacity: 0.5 }]}
                  disabled={busy || !email.trim() || !role}
                  onPress={submitInvite}
                >
                  {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Envoyer l’invitation</Text>}
                </TouchableOpacity>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={!!roleEdit} animationType="slide" transparent onRequestClose={() => setRoleEdit(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Niveau de {roleEdit ? displayName(roleEdit) : ''}</Text>
            <View style={{ height: 12 }} />
            <RolePicker value={roleEditValue} onChange={setRoleEditValue} />
            <TouchableOpacity style={[styles.primary, busy && { opacity: 0.5 }]} disabled={busy} onPress={saveRole}>
              <Text style={styles.primaryText}>Enregistrer</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondary} onPress={() => setRoleEdit(null)}>
              <Text style={styles.secondaryText}>Annuler</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    paddingHorizontal: 20,
    paddingVertical: 18,
  },
  entryLabel: { flex: 1, fontSize: 15, fontWeight: '500', color: '#333' },
  entrySummary: { fontSize: 13, color: '#64748b' },
  transferNote: { backgroundColor: '#fffbeb', borderWidth: 1, borderColor: '#fde68a', borderRadius: 10, padding: 12, marginTop: 14 },
  transferTitle: { fontSize: 14, fontWeight: '600', color: '#78350f' },
  transferText: { fontSize: 12, color: '#78350f', marginTop: 2 },
  transferCancel: { fontSize: 14, fontWeight: '600', color: '#78350f', textDecorationLine: 'underline', marginTop: 8 },
  action: { paddingVertical: 15, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  actionText: { fontSize: 15, color: '#0f172a' },
  payoutBox: { borderTopWidth: 1, borderTopColor: '#f1f5f9', marginTop: 12, paddingTop: 14, gap: 6 },
  payoutTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  payoutText: { fontSize: 12, color: '#64748b', marginBottom: 4 },
  payoutOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  payoutLabel: { flex: 1, fontSize: 14, color: '#0f172a' },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: '#0f172a' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#0f172a' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#e2e8f0', marginBottom: 14 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  empty: { backgroundColor: '#f8fafc', borderRadius: 10, paddingVertical: 22, alignItems: 'center', marginTop: 16 },
  emptyText: { fontSize: 14, color: '#64748b' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 8, alignSelf: 'flex-start' },
  backText: { fontSize: 14, color: '#64748b' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  avatar: { width: 36, height: 36, borderRadius: 18 },
  avatarFallback: { backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  avatarLetter: { fontSize: 14, fontWeight: '600', color: '#475569' },
  rowName: { fontSize: 14, fontWeight: '500', color: '#0f172a' },
  rowMeta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 34,
  },
  sheetTitle: { fontSize: 18, fontWeight: '600', color: '#0f172a' },
  sheetText: { fontSize: 13, color: '#64748b', marginTop: 6, lineHeight: 18 },
  label: { fontSize: 14, fontWeight: '500', color: '#0f172a', marginTop: 16, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    fontSize: 15,
    color: '#0f172a',
  },
  roleOption: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12 },
  roleOptionActive: { borderColor: '#0f172a', backgroundColor: '#f8fafc' },
  roleTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  roleText: { fontSize: 12, color: '#64748b', marginTop: 2 },
  primary: {
    backgroundColor: '#0f172a',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 20,
  },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  secondary: { borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  secondaryText: { color: '#0f172a', fontSize: 15 },
});
