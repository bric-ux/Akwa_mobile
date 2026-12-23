/**
 * Admin — Discussions entre utilisateurs (avenant CGU art. 3.21 bis), même logique que le site
 * (website/src/pages/AdminConversationsPage.tsx).
 *
 * Liste = métadonnées seulement. Ouvrir une conversation exige un motif ; chaque ouverture est
 * enregistrée côté serveur (admin_open_conversation). Interrupteur des notifications d'alerte.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { supabase } from '../services/supabase';

const rpc = (fn: string, args?: Record<string, unknown>) => (supabase.rpc as any)(fn, args);
const ACCENT = '#e67e22';

type ConversationRow = {
  conversation_id: string;
  last_message_at: string | null;
  messages_count: number;
  guest_name: string | null;
  host_name: string | null;
  listing_type: string | null;
  listing_title: string | null;
  open_flags: number;
  flag_reasons: string[] | null;
  last_access_at: string | null;
};

type Message = {
  sender_id: string;
  id: string;
  sender_name: string | null;
  message: string | null;
  file_url: string | null;
  file_name: string | null;
  created_at: string;
  flag_reasons: string[] | null;
};

type AccessRow = {
  id: string;
  created_at: string;
  admin_name: string | null;
  reason: string;
  note: string | null;
};

const ACCESS_REASONS = [
  { value: 'flag_review', label: 'Vérifier une alerte automatique' },
  { value: 'dispute', label: 'Litige ou réclamation' },
  { value: 'report', label: "Signalement d'un utilisateur" },
  { value: 'fraud', label: 'Suspicion de fraude' },
  { value: 'safety', label: 'Sécurité des personnes' },
];
const REASON_LABEL: Record<string, string> = Object.fromEntries(ACCESS_REASONS.map((r) => [r.value, r.label]));
const FLAG_LABEL: Record<string, string> = {
  phone: 'Téléphone',
  email: 'E-mail',
  whatsapp: 'WhatsApp / externe',
  offsite_payment: 'Paiement hors plateforme',
  user_report: 'Signalée par un utilisateur',
};
const LISTING_LABEL: Record<string, string> = { property: 'Résidence', vehicle: 'Véhicule', monthly: 'Bail' };

const fmt = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })} ${d.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
};

type PrefKey = 'new_conversation_alerts' | 'conversation_alerts' | 'report_alerts';
type Prefs = Record<PrefKey, boolean>;
const PREF_LABELS: Record<PrefKey, string> = {
  new_conversation_alerts: 'Notif. nouvelles discussions',
  conversation_alerts: 'Notif. messages suspects',
  report_alerts: 'Notif. signalements',
};

const AdminConversationsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute();
  const routeParams = route.params as { conversationId?: string; tab?: string } | undefined;
  const openConversationId = routeParams?.conversationId;

  const [tab, setTab] = useState<'flagged' | 'all' | 'log'>(routeParams?.tab === 'all' ? 'all' : 'flagged');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [log, setLog] = useState<AccessRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [prefs, setPrefs] = useState<Prefs | null>(null);

  const [target, setTarget] = useState<ConversationRow | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [opening, setOpening] = useState(false);
  const [messages, setMessages] = useState<Message[] | null>(null);

  const load = useCallback(async () => {
    if (tab === 'log') {
      const { data, error } = await rpc('admin_list_conversation_access', { p_limit: 200 });
      setUnavailable(Boolean(error));
      setLog((data as AccessRow[]) || []);
    } else {
      const { data, error } = await rpc('admin_list_conversations', {
        p_filter: tab,
        p_search: search.trim() || null,
        p_limit: 100,
        p_offset: 0,
      });
      setUnavailable(Boolean(error));
      setRows((data as ConversationRow[]) || []);
    }
    setLoading(false);
  }, [tab, search]);

  useEffect(() => {
    setLoading(true);
    const id = setTimeout(load, search ? 350 : 0);
    return () => clearTimeout(id);
  }, [load, search]);

  useEffect(() => {
    rpc('admin_get_notification_preferences').then(({ data }: { data: Partial<Prefs> | null }) =>
      setPrefs({
        new_conversation_alerts: data?.new_conversation_alerts !== false,
        conversation_alerts: data?.conversation_alerts !== false,
        report_alerts: data?.report_alerts !== false,
      })
    );
  }, []);

  // Ouverture depuis une notification : proposer directement la conversation signalée.
  useEffect(() => {
    if (!openConversationId || loading || tab !== 'flagged') return;
    navigation.setParams?.({ conversationId: undefined });
    const row = rows.find((r) => r.conversation_id === openConversationId);
    if (row) startOpen(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openConversationId, loading]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const togglePref = async (key: PrefKey, next: boolean) => {
    if (!prefs) return;
    const previous = prefs;
    setPrefs({ ...prefs, [key]: next });
    const { error } = await rpc('admin_set_notification_preference', { p_key: key, p_enabled: next });
    if (error) {
      setPrefs(previous);
      Alert.alert('Erreur', error.message);
    }
  };

  const startOpen = (row: ConversationRow) => {
    setTarget(row);
    setReason(row.open_flags > 0 ? 'flag_review' : '');
    setNote('');
    setMessages(null);
  };

  const confirmOpen = async () => {
    if (!target || !reason) return;
    setOpening(true);
    const { data, error } = await rpc('admin_open_conversation', {
      p_conversation_id: target.conversation_id,
      p_reason: reason,
      p_note: note.trim() || null,
    });
    setOpening(false);
    if (error) {
      Alert.alert('Ouverture impossible', error.message);
      return;
    }
    setMessages(((data as { messages?: Message[] })?.messages || []) as Message[]);
  };

  // Avertissement à l'auteur d'un message signalé : aperçu, puis envoi dans son fil « Service AkwaHome ».
  const warnUser = async (userId: string, name: string) => {
    if (!target) return;
    const { data, error } = await supabase.functions.invoke('admin-conduct-warning', {
      body: { conversationId: target.conversation_id, userId, preview: true },
    });
    if (error || !data?.text) {
      Alert.alert('Aperçu impossible', error?.message || data?.error || 'Erreur');
      return;
    }
    const title = `${data.level === 2 ? 'Dernier avertissement' : 'Avertissement'} à ${name}`;
    const info = `${data.has_push ? 'Avec notification sur son téléphone.' : 'Sans notification (pas d’app ou notifications coupées).'}${data.previous ? ` Déjà ${data.previous} avertissement(s).` : ''}`;
    Alert.alert(title, `${info}\n\n${data.text}`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Envoyer',
        style: 'destructive',
        onPress: async () => {
          const { data: res, error: sendErr } = await supabase.functions.invoke('admin-conduct-warning', {
            body: { conversationId: target.conversation_id, userId },
          });
          if (sendErr || !res?.ok) {
            Alert.alert('Envoi impossible', sendErr?.message || res?.error || 'Erreur');
            return;
          }
          Alert.alert('Envoyé', `${name} le reçoit dans « Service AkwaHome »${res.push_sent ? ', avec une notification' : ''}.`);
          load();
        },
      },
    ]);
  };

  const markReviewed = async () => {
    if (!target) return;
    const { error } = await rpc('admin_review_conversation_flags', { p_conversation_id: target.conversation_id });
    if (error) {
      Alert.alert('Erreur', error.message);
      return;
    }
    setTarget(null);
    load();
  };

  const renderRow = ({ item: r }: { item: ConversationRow }) => (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>
        {r.guest_name || 'Voyageur'} ↔ {r.host_name || 'Hôte'}
      </Text>
      <Text style={styles.cardSub}>
        {r.listing_type ? `${LISTING_LABEL[r.listing_type] || ''} · ` : ''}
        {r.listing_title || 'Sans annonce'} · {r.messages_count} message{r.messages_count > 1 ? 's' : ''} · dernier{' '}
        {fmt(r.last_message_at)}
      </Text>
      <View style={styles.chips}>
        {(r.flag_reasons || []).map((f) => (
          <View key={f} style={styles.flagChip}>
            <Ionicons name="alert-circle" size={12} color="#b91c1c" />
            <Text style={styles.flagChipText}>{FLAG_LABEL[f] || f}</Text>
          </View>
        ))}
        {r.last_access_at ? (
          <View style={styles.grayChip}>
            <Text style={styles.grayChipText}>Consultée {fmt(r.last_access_at)}</Text>
          </View>
        ) : null}
      </View>
      <TouchableOpacity style={styles.openButton} onPress={() => startOpen(r)}>
        <Ionicons name="lock-closed-outline" size={16} color={ACCENT} />
        <Text style={styles.openButtonText}>Ouvrir</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Discussions</Text>
        <View style={styles.placeholder} />
      </View>

      <View style={styles.top}>
        <Text style={styles.intro}>
          Une conversation ne s'ouvre qu'avec un motif (CGU art. 3.21 bis) ; chaque ouverture est enregistrée.
        </Text>
        {(Object.keys(PREF_LABELS) as PrefKey[]).map((key) => (
          <View key={key} style={styles.alertRow}>
            <Ionicons
              name={prefs?.[key] !== false ? 'notifications' : 'notifications-off'}
              size={18}
              color={prefs?.[key] !== false ? ACCENT : '#999'}
            />
            <Text style={styles.alertLabel}>{PREF_LABELS[key]}</Text>
            <Switch
              value={prefs ? prefs[key] : true}
              disabled={!prefs}
              onValueChange={(v) => togglePref(key, v)}
              trackColor={{ true: ACCENT }}
            />
          </View>
        ))}
        <View style={styles.tabs}>
          {(
            [
              ['flagged', 'À vérifier'],
              ['all', 'Toutes'],
              ['log', 'Journal'],
            ] as const
          ).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.tab, tab === key && styles.tabActive]}
              onPress={() => setTab(key)}
            >
              <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {tab !== 'log' ? (
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Rechercher un nom, une annonce…"
            style={styles.search}
            placeholderTextColor="#999"
          />
        ) : null}
      </View>

      {unavailable ? (
        <Text style={styles.warning}>
          Fonctionnalité indisponible : migration non appliquée ou compte sans rôle administrateur complet.
        </Text>
      ) : loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={ACCENT} />
      ) : tab === 'log' ? (
        <FlatList
          data={log}
          keyExtractor={(l) => l.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={<Text style={styles.empty}>Aucune consultation enregistrée.</Text>}
          renderItem={({ item: l }) => (
            <View style={styles.logRow}>
              <Text style={styles.logDate}>{fmt(l.created_at)}</Text>
              <Text style={styles.logText}>
                <Text style={{ fontWeight: '600' }}>{l.admin_name || 'Admin'}</Text> · {REASON_LABEL[l.reason] || l.reason}
                {l.note ? ` · « ${l.note} »` : ''}
              </Text>
            </View>
          )}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.conversation_id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={
            <Text style={styles.empty}>{tab === 'flagged' ? 'Aucune alerte à vérifier.' : 'Aucune discussion.'}</Text>
          }
          renderItem={renderRow}
        />
      )}

      <Modal visible={!!target} animationType="slide" onRequestClose={() => setTarget(null)}>
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => setTarget(null)} style={styles.backButton}>
              <Ionicons name="close" size={24} color="#333" />
            </TouchableOpacity>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {target ? `${target.guest_name || 'Voyageur'} ↔ ${target.host_name || 'Hôte'}` : ''}
            </Text>
            <View style={styles.placeholder} />
          </View>
          <ScrollView contentContainerStyle={styles.modalContent} keyboardShouldPersistTaps="handled">
            {messages === null ? (
              <>
                <Text style={styles.intro}>
                  Ces messages sont privés. Indiquez pourquoi vous ouvrez cette conversation : l'accès sera enregistré à
                  votre nom.
                </Text>
                {ACCESS_REASONS.map((r) => (
                  <TouchableOpacity key={r.value} style={styles.reasonRow} onPress={() => setReason(r.value)}>
                    <Ionicons
                      name={reason === r.value ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={reason === r.value ? ACCENT : '#999'}
                    />
                    <Text style={styles.reasonText}>{r.label}</Text>
                  </TouchableOpacity>
                ))}
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder="Précision (facultatif)"
                  style={[styles.search, { marginTop: 12, minHeight: 60 }]}
                  multiline
                  placeholderTextColor="#999"
                />
                <TouchableOpacity
                  style={[styles.primaryButton, (!reason || opening) && { opacity: 0.5 }]}
                  disabled={!reason || opening}
                  onPress={confirmOpen}
                >
                  {opening ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Ouvrir la conversation</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                {messages.length === 0 ? <Text style={styles.empty}>Aucun message.</Text> : null}
                {messages.map((m) => (
                  <View key={m.id} style={[styles.message, m.flag_reasons?.length ? styles.messageFlagged : null]}>
                    <Text style={styles.messageMeta}>
                      <Text style={{ fontWeight: '600', color: '#333' }}>{m.sender_name || 'Utilisateur'}</Text> ·{' '}
                      {fmt(m.created_at)}
                      {(m.flag_reasons || []).length
                        ? ` · ${(m.flag_reasons || []).map((f) => FLAG_LABEL[f] || f).join(', ')}`
                        : ''}
                    </Text>
                    {m.message ? <Text style={styles.messageText}>{m.message}</Text> : null}
                    {m.file_url ? (
                      <Text style={styles.link} onPress={() => Linking.openURL(m.file_url!)}>
                        {m.file_name || 'Pièce jointe'}
                      </Text>
                    ) : null}
                    {m.flag_reasons?.length && m.sender_id ? (
                      <TouchableOpacity style={styles.warnButton} onPress={() => warnUser(m.sender_id, m.sender_name || 'Utilisateur')}>
                        <Ionicons name="warning-outline" size={16} color="#8a5a00" />
                        <Text style={styles.warnButtonText}>Avertir {m.sender_name || 'l’auteur'}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))}
                {target && target.open_flags > 0 ? (
                  <TouchableOpacity style={styles.primaryButton} onPress={markReviewed}>
                    <Text style={styles.primaryButtonText}>Marquer les alertes comme traitées</Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8f9fa' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  backButton: { padding: 10 },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: '#333' },
  placeholder: { width: 44 },
  top: { padding: 16, paddingBottom: 8 },
  intro: { fontSize: 13, lineHeight: 19, color: '#666' },
  alertRow: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#eee',
  },
  alertLabel: { flex: 1, fontSize: 14, color: '#333' },
  tabs: { marginTop: 12, flexDirection: 'row', backgroundColor: '#fff', borderRadius: 10, padding: 4, borderWidth: 1, borderColor: '#eee' },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  tabActive: { backgroundColor: '#1f2937' },
  tabText: { fontSize: 13, color: '#555' },
  tabTextActive: { color: '#fff', fontWeight: '600' },
  search: {
    marginTop: 10,
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#333',
  },
  warning: { margin: 16, padding: 12, backgroundColor: '#fffbeb', color: '#92400e', borderRadius: 8, fontSize: 13 },
  list: { padding: 16, paddingTop: 4, paddingBottom: 40 },
  empty: { textAlign: 'center', color: '#888', marginTop: 32, fontSize: 14 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#eee' },
  cardTitle: { fontSize: 15, fontWeight: '600', color: '#222' },
  cardSub: { marginTop: 4, fontSize: 13, color: '#666', lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  flagChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fef2f2', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  flagChipText: { fontSize: 11, fontWeight: '600', color: '#b91c1c' },
  grayChip: { backgroundColor: '#f1f5f9', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  grayChipText: { fontSize: 11, color: '#475569' },
  openButton: {
    marginTop: 10,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: ACCENT,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  openButtonText: { color: ACCENT, fontWeight: '600', fontSize: 13 },
  logRow: { backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#eee' },
  logDate: { fontSize: 12, color: '#888' },
  logText: { marginTop: 2, fontSize: 13, color: '#333' },
  modalContent: { padding: 16, paddingBottom: 40 },
  reasonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  reasonText: { fontSize: 14, color: '#333', flex: 1 },
  warnButton: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderColor: '#f0c36d', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  warnButtonText: { color: '#8a5a00', fontWeight: '600', fontSize: 13.5 },
  primaryButton: { marginTop: 16, backgroundColor: ACCENT, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  primaryButtonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  message: { backgroundColor: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: '#eee' },
  messageFlagged: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
  messageMeta: { fontSize: 12, color: '#888', marginBottom: 4 },
  messageText: { fontSize: 14, color: '#222', lineHeight: 20 },
  link: { marginTop: 4, color: ACCENT, textDecorationLine: 'underline' },
});

export default AdminConversationsScreen;
