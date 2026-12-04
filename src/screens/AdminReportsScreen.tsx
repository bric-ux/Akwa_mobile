/**
 * Admin — Signalements d'annonces et de discussions (submit_report). Pendant de /admin/reports.
 * Réservé aux admins complets.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { supabase } from '../services/supabase';

const ACCENT = '#e67e22';
const rpc = (fn: string, args?: Record<string, unknown>) => (supabase.rpc as any)(fn, args);

type Report = {
  id: string;
  target_type: 'property' | 'vehicle' | 'monthly_listing' | 'conversation';
  target_id: string;
  target_title: string | null;
  reporter_name: string | null;
  reason: string;
  description: string | null;
  status: 'open' | 'resolved' | 'dismissed';
  admin_note: string | null;
  created_at: string;
  reports_on_target: number;
};

const TARGET_LABEL: Record<Report['target_type'], string> = {
  property: 'Résidence',
  vehicle: 'Véhicule',
  monthly_listing: 'Annonce bail',
  conversation: 'Discussion',
};
const REASON_LABEL: Record<string, string> = {
  scam: 'Arnaque',
  false_information: 'Informations fausses',
  inappropriate_content: 'Contenu inapproprié',
  safety_concern: 'Sécurité',
  offsite_payment: 'Paiement / contact hors plateforme',
  harassment: 'Harcèlement, insultes',
  discrimination: 'Discrimination',
  spam: 'Spam',
  other: 'Autre',
};
const STATUS_LABEL: Record<Report['status'], string> = { open: 'Ouvert', resolved: 'Traité', dismissed: 'Rejeté' };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const AdminReportsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute();
  const highlight = (route.params as { reportId?: string } | undefined)?.reportId;
  const [status, setStatus] = useState<'open' | 'all'>('open');
  const [rows, setRows] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await rpc('admin_list_reports', { p_status: status, p_limit: 200 });
    setUnavailable(Boolean(error));
    setRows((data as Report[]) || []);
    setLoading(false);
  }, [status]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const resolve = async (r: Report, next: 'resolved' | 'dismissed' | 'open') => {
    setBusy(r.id);
    const { error } = await rpc('admin_resolve_report', { p_report_id: r.id, p_status: next, p_note: notes[r.id] || null });
    setBusy(null);
    if (error) {
      Alert.alert('Erreur', error.message);
      return;
    }
    load();
  };

  const openTarget = (r: Report) => {
    if (r.target_type === 'property') navigation.navigate('PropertyDetails', { propertyId: r.target_id });
    else if (r.target_type === 'vehicle') navigation.navigate('VehicleDetails', { vehicleId: r.target_id });
    else if (r.target_type === 'monthly_listing') navigation.navigate('MonthlyRentalListingDetail', { listingId: r.target_id });
    else navigation.navigate('AdminConversations', { conversationId: r.target_id });
  };

  const renderItem = ({ item: r }: { item: Report }) => (
    <View style={[styles.card, highlight === r.id && styles.cardHighlight]}>
      <View style={styles.cardHead}>
        <Text style={styles.meta}>
          {TARGET_LABEL[r.target_type]} · {fmt(r.created_at)}
        </Text>
        <View style={[styles.badge, r.status === 'open' ? styles.badgeOpen : styles.badgeClosed]}>
          <Text style={[styles.badgeText, { color: r.status === 'open' ? '#b91c1c' : '#475569' }]}>
            {STATUS_LABEL[r.status]}
          </Text>
        </View>
      </View>
      <Text style={styles.title}>{r.target_title || '(élément supprimé)'}</Text>
      <Text style={styles.reason}>
        {REASON_LABEL[r.reason] || r.reason}
        {r.reporter_name ? ` · par ${r.reporter_name}` : ''}
        {r.reports_on_target > 1 ? ` · ${r.reports_on_target} signalements` : ''}
      </Text>
      {r.description ? <Text style={styles.description}>{r.description}</Text> : null}
      {r.admin_note ? <Text style={styles.note}>Note admin : {r.admin_note}</Text> : null}
      {r.status === 'open' ? (
        <TextInput
          value={notes[r.id] || ''}
          onChangeText={(v) => setNotes((n) => ({ ...n, [r.id]: v }))}
          placeholder="Note interne (facultatif)"
          style={styles.input}
        />
      ) : null}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.actionOutline} onPress={() => openTarget(r)}>
          <Ionicons name="open-outline" size={16} color="#333" />
          <Text style={styles.actionOutlineText}>{r.target_type === 'conversation' ? 'Ouvrir' : "Voir l'annonce"}</Text>
        </TouchableOpacity>
        {busy === r.id ? (
          <ActivityIndicator color={ACCENT} />
        ) : r.status === 'open' ? (
          <>
            <TouchableOpacity style={styles.actionPrimary} onPress={() => resolve(r, 'resolved')}>
              <Text style={styles.actionPrimaryText}>Traité</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionGhost} onPress={() => resolve(r, 'dismissed')}>
              <Text style={styles.actionGhostText}>Rejeter</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity style={styles.actionGhost} onPress={() => resolve(r, 'open')}>
            <Text style={styles.actionGhostText}>Rouvrir</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Signalements</Text>
        <View style={styles.placeholder} />
      </View>
      <View style={styles.tabs}>
        {(
          [
            ['open', 'Ouverts'],
            ['all', 'Tous'],
          ] as const
        ).map(([key, label]) => (
          <TouchableOpacity key={key} style={[styles.tab, status === key && styles.tabActive]} onPress={() => setStatus(key)}>
            <Text style={[styles.tabText, status === key && styles.tabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {unavailable ? (
        <Text style={styles.warning}>Accès refusé ou migration non appliquée.</Text>
      ) : loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={ACCENT} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={<Text style={styles.empty}>Aucun signalement.</Text>}
        />
      )}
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
  headerTitle: { fontSize: 17, fontWeight: '600', color: '#333' },
  placeholder: { width: 44 },
  tabs: { flexDirection: 'row', margin: 16, marginBottom: 0, backgroundColor: '#fff', borderRadius: 10, padding: 4, borderWidth: 1, borderColor: '#eee' },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  tabActive: { backgroundColor: '#222' },
  tabText: { color: '#555', fontWeight: '500' },
  tabTextActive: { color: '#fff' },
  warning: { margin: 16, padding: 12, backgroundColor: '#fffbeb', color: '#92400e', borderRadius: 8, fontSize: 13 },
  list: { padding: 16, paddingBottom: 40 },
  empty: { textAlign: 'center', color: '#888', marginTop: 32 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#eee' },
  cardHighlight: { borderColor: ACCENT, borderWidth: 2 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  meta: { fontSize: 12, color: '#888', flex: 1 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeOpen: { backgroundColor: '#fef2f2' },
  badgeClosed: { backgroundColor: '#f1f5f9' },
  badgeText: { fontSize: 11, fontWeight: '600' },
  title: { marginTop: 6, fontSize: 15, fontWeight: '700', color: '#222' },
  reason: { marginTop: 4, fontSize: 13, color: '#444' },
  description: { marginTop: 8, fontSize: 13, color: '#444', backgroundColor: '#f8f9fa', borderRadius: 8, padding: 8 },
  note: { marginTop: 6, fontSize: 12, color: '#888' },
  input: { marginTop: 10, borderWidth: 1, borderColor: '#ddd', borderRadius: 8, padding: 8, fontSize: 13 },
  actions: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  actionOutline: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: '#ddd', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  actionOutlineText: { color: '#333', fontSize: 13, fontWeight: '500' },
  actionPrimary: { backgroundColor: ACCENT, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  actionPrimaryText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  actionGhost: { paddingHorizontal: 10, paddingVertical: 8 },
  actionGhostText: { color: '#555', fontSize: 13, fontWeight: '500' },
});

export default AdminReportsScreen;
