/**
 * Signaler une annonce (résidence, véhicule, bail) ou une discussion.
 * Passe par submit_report (un signalement ouvert par personne et par cible) ; les admins
 * reçoivent une alerte. Pendant du composant ReportDialog du site.
 */
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { supabase } from '../services/supabase';

export type ReportTargetType = 'property' | 'vehicle' | 'monthly_listing' | 'conversation';

const LISTING_REASONS: [string, string][] = [
  ['scam', 'Arnaque ou annonce suspecte'],
  ['false_information', 'Informations ou photos fausses'],
  ['offsite_payment', 'Demande de paiement hors AkwaHome'],
  ['inappropriate_content', 'Contenu inapproprié'],
  ['discrimination', 'Discrimination'],
  ['safety_concern', 'Problème de sécurité'],
  ['other', 'Autre'],
];
const CONVERSATION_REASONS: [string, string][] = [
  ['offsite_payment', 'Demande de paiement ou de contact hors AkwaHome'],
  ['scam', "Tentative d'arnaque"],
  ['harassment', 'Harcèlement, insultes ou menaces'],
  ['discrimination', 'Discrimination'],
  ['spam', 'Spam ou publicité'],
  ['safety_concern', 'Problème de sécurité'],
  ['other', 'Autre'],
];
const TITLES: Record<ReportTargetType, string> = {
  property: 'Signaler ce logement',
  vehicle: 'Signaler ce véhicule',
  monthly_listing: 'Signaler cette annonce',
  conversation: 'Signaler cette discussion',
};
const ERRORS: Record<string, string> = {
  login_required: 'Connectez-vous pour envoyer un signalement.',
  not_found: 'Élément introuvable.',
  rate_limited: "Trop de signalements envoyés aujourd'hui. Réessayez demain.",
};

export const ReportModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
}> = ({ visible, onClose, targetType, targetId }) => {
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [sending, setSending] = useState(false);
  const reasons = targetType === 'conversation' ? CONVERSATION_REASONS : LISTING_REASONS;

  const submit = async () => {
    if (!reason) return;
    setSending(true);
    const { data, error } = await (supabase.rpc as any)('submit_report', {
      p_target_type: targetType,
      p_target_id: targetId,
      p_reason: reason,
      p_description: description.trim() || null,
    });
    setSending(false);
    if (error || !data?.ok) {
      Alert.alert('Signalement non envoyé', ERRORS[data?.error] || 'Réessayez dans un instant.');
      return;
    }
    Alert.alert(
      data.status === 'already_reported' ? 'Déjà signalé' : 'Signalement envoyé',
      data.status === 'already_reported'
        ? "Votre signalement précédent est en cours d'examen."
        : "Merci. Notre équipe va l'examiner rapidement."
    );
    setReason('');
    setDescription('');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <Text style={styles.title}>{TITLES[targetType]}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color="#333" />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.hint}>
              {targetType === 'conversation'
                ? "L'autre personne n'est pas prévenue. Un administrateur pourra consulter cette discussion pour traiter votre signalement."
                : "Le propriétaire de l'annonce n'est pas prévenu de votre signalement."}
            </Text>
            {reasons.map(([value, label]) => (
              <TouchableOpacity
                key={value}
                style={[styles.option, reason === value && styles.optionActive]}
                onPress={() => setReason(value)}
              >
                <Ionicons
                  name={reason === value ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={reason === value ? '#e67e22' : '#999'}
                />
                <Text style={styles.optionText}>{label}</Text>
              </TouchableOpacity>
            ))}
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Détails (facultatif)"
              multiline
              maxLength={2000}
              style={styles.input}
            />
            <TouchableOpacity
              style={[styles.submit, (!reason || sending) && { opacity: 0.5 }]}
              disabled={!reason || sending}
              onPress={submit}
            >
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Envoyer le signalement</Text>}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/** Lien discret « Signaler … » + modal. */
export const ReportLink: React.FC<{ targetType: ReportTargetType; targetId: string; label?: string }> = ({
  targetType,
  targetId,
  label,
}) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity style={styles.link} onPress={() => setOpen(true)}>
        <Ionicons name="flag-outline" size={16} color="#666" />
        <Text style={styles.linkText}>{label ?? TITLES[targetType]}</Text>
      </TouchableOpacity>
      <ReportModal visible={open} onClose={() => setOpen(false)} targetType={targetType} targetId={targetId} />
    </>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '90%' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 17, fontWeight: '700', color: '#222' },
  hint: { fontSize: 13, color: '#666', marginBottom: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#eee',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  optionActive: { borderColor: '#e67e22', backgroundColor: '#fff7ef' },
  optionText: { flex: 1, fontSize: 14, color: '#333' },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    padding: 10,
    minHeight: 80,
    textAlignVertical: 'top',
    fontSize: 14,
    marginTop: 4,
  },
  submit: { backgroundColor: '#e67e22', borderRadius: 10, padding: 14, alignItems: 'center', marginTop: 12, marginBottom: 20 },
  submitText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12 },
  linkText: { color: '#666', fontSize: 14, textDecorationLine: 'underline' },
});
