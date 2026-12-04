/**
 * Admin — Campagnes de codes promo (influenceurs), version mobile.
 * Liste, statistiques, activation / désactivation (effet immédiat sur le site et l'app),
 * partage du lien. La création et la modification détaillée se font sur le site
 * (www.akwahome.com/admin/promo-campaigns), dont c'est le pendant.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  RefreshControl,
  Share,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../services/supabase';

const db = supabase as any;
const ACCENT = '#e67e22';
const SITE = 'https://www.akwahome.com';

type Campaign = {
  id: string;
  name: string;
  code: string;
  influencer_name: string | null;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_discount: number | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  commission_type: 'none' | 'percent' | 'fixed';
  commission_value: number;
};

type Stats = {
  campaign_id: string;
  bookings_count: number;
  revenue: number;
  discount_total: number;
  commission_due: number;
};

const fcfa = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} FCFA`;

const discountText = (c: Campaign) =>
  c.discount_type === 'fixed'
    ? `−${fcfa(c.discount_value)}`
    : `−${c.discount_value} %${c.max_discount ? ` (max ${fcfa(c.max_discount)})` : ''}`;

function status(c: Campaign): { label: string; color: string; bg: string } {
  const now = Date.now();
  if (!c.is_active) return { label: 'Inactive', color: '#475569', bg: '#f1f5f9' };
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return { label: 'Programmée', color: '#b45309', bg: '#fffbeb' };
  if (c.ends_at && new Date(c.ends_at).getTime() < now) return { label: 'Terminée', color: '#475569', bg: '#f1f5f9' };
  return { label: 'Active', color: '#047857', bg: '#ecfdf5' };
}

const AdminPromoCampaignsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [stats, setStats] = useState<Record<string, Stats>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db.from('promo_campaigns').select('*').order('created_at', { ascending: false });
    if (error) {
      setUnavailable(true);
      setLoading(false);
      return;
    }
    setUnavailable(false);
    setCampaigns((data || []) as Campaign[]);
    const { data: s } = await db.rpc('promo_campaign_stats');
    const map: Record<string, Stats> = {};
    for (const row of (s || []) as Stats[]) map[row.campaign_id] = row;
    setStats(map);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const totals = useMemo(() => {
    const all = Object.values(stats);
    return {
      bookings: all.reduce((a, s) => a + (s.bookings_count || 0), 0),
      discount: all.reduce((a, s) => a + Number(s.discount_total || 0), 0),
      commission: all.reduce((a, s) => a + Number(s.commission_due || 0), 0),
    };
  }, [stats]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const toggle = (c: Campaign, next: boolean) => {
    Alert.alert(
      next ? 'Activer la campagne ?' : 'Désactiver la campagne ?',
      `${c.code} sera ${next ? 'utilisable' : 'refusé'} immédiatement sur le site et l'application.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: next ? 'Activer' : 'Désactiver',
          style: next ? 'default' : 'destructive',
          onPress: async () => {
            setTogglingId(c.id);
            const { error } = await db.from('promo_campaigns').update({ is_active: next }).eq('id', c.id);
            setTogglingId(null);
            if (error) {
              Alert.alert('Erreur', error.message);
              return;
            }
            setCampaigns((list) => list.map((x) => (x.id === c.id ? { ...x, is_active: next } : x)));
          },
        },
      ]
    );
  };

  const shareLink = (c: Campaign) => {
    const url = `${SITE}/?promo=${encodeURIComponent(c.code)}`;
    Share.share({ message: `Code ${c.code} : ${url}`, url }).catch(() => {});
  };

  const renderItem = ({ item: c }: { item: Campaign }) => {
    const st = status(c);
    const s = stats[c.id];
    return (
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <View style={{ flex: 1 }}>
            <Text style={styles.code}>{c.code}</Text>
            <Text style={styles.name} numberOfLines={2}>
              {c.name}
              {c.influencer_name ? ` · ${c.influencer_name}` : ''}
            </Text>
          </View>
          {togglingId === c.id ? (
            <ActivityIndicator color={ACCENT} />
          ) : (
            <Switch value={c.is_active} onValueChange={(v) => toggle(c, v)} trackColor={{ true: ACCENT }} />
          )}
        </View>
        <View style={styles.row}>
          <View style={[styles.badge, { backgroundColor: st.bg }]}>
            <Text style={[styles.badgeText, { color: st.color }]}>{st.label}</Text>
          </View>
          <Text style={styles.discount}>{discountText(c)}</Text>
        </View>
        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{s?.bookings_count ?? 0}</Text>
            <Text style={styles.statLabel}>Réservations</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{fcfa(s?.discount_total)}</Text>
            <Text style={styles.statLabel}>Remises</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{fcfa(s?.commission_due)}</Text>
            <Text style={styles.statLabel}>Commission</Text>
          </View>
        </View>
        <TouchableOpacity style={styles.linkButton} onPress={() => shareLink(c)}>
          <Ionicons name="share-social-outline" size={16} color={ACCENT} />
          <Text style={styles.linkButtonText}>Partager le lien</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Campagnes promo</Text>
        <View style={styles.placeholder} />
      </View>

      {unavailable ? (
        <Text style={styles.warning}>Campagnes indisponibles (migration non appliquée ou accès refusé).</Text>
      ) : loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={ACCENT} />
      ) : (
        <FlatList
          data={campaigns}
          keyExtractor={(c) => c.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListHeaderComponent={
            <View>
              <View style={styles.totals}>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{totals.bookings}</Text>
                  <Text style={styles.statLabel}>Réservations</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{fcfa(totals.discount)}</Text>
                  <Text style={styles.statLabel}>Remises payées</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{fcfa(totals.commission)}</Text>
                  <Text style={styles.statLabel}>Commissions</Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.webLink}
                onPress={() => Linking.openURL(`${SITE}/admin/promo-campaigns`)}
              >
                <Ionicons name="open-outline" size={16} color="#475569" />
                <Text style={styles.webLinkText}>Créer ou modifier une campagne sur le site</Text>
              </TouchableOpacity>
            </View>
          }
          ListEmptyComponent={<Text style={styles.empty}>Aucune campagne pour le moment.</Text>}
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
  warning: { margin: 16, padding: 12, backgroundColor: '#fffbeb', color: '#92400e', borderRadius: 8, fontSize: 13 },
  list: { padding: 16, paddingBottom: 40 },
  totals: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#eee',
  },
  webLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12 },
  webLinkText: { color: '#475569', fontSize: 13, textDecorationLine: 'underline' },
  empty: { textAlign: 'center', color: '#888', marginTop: 32 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#eee' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  code: { fontSize: 17, fontWeight: '700', color: '#222', letterSpacing: 0.5 },
  name: { marginTop: 2, fontSize: 13, color: '#666' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  discount: { fontSize: 14, fontWeight: '600', color: '#047857' },
  statsRow: { flexDirection: 'row', marginTop: 12, borderTopWidth: 1, borderTopColor: '#f1f1f1', paddingTop: 10 },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 14, fontWeight: '700', color: '#222' },
  statLabel: { marginTop: 2, fontSize: 11, color: '#888' },
  linkButton: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  linkButtonText: { color: ACCENT, fontWeight: '600', fontSize: 13 },
});

export default AdminPromoCampaignsScreen;
