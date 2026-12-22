import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { AKWAHOME_SUPPORT_KIND } from '../constants/supportMessaging';

/**
 * Admin › Équipe AkwaHome : les échanges entre l'équipe et les utilisateurs (fils « Service AkwaHome »).
 * Séparé de la messagerie personnelle : certains membres de l'équipe sont aussi hôtes.
 * Côté utilisateur, le fil s'affiche toujours « Service AkwaHome · Équipe AkwaHome ».
 */

type Thread = {
  id: string;
  guestId: string;
  name: string;
  lastText: string;
  lastAt: string | null;
  awaitingReply: boolean;
};

const INK = '#0f172a';
const MUTED = '#64748b';
const GREEN = '#2E7D32';

const fmtWhen = (d: string | null) => {
  if (!d) return '';
  const date = new Date(d);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

const AdminSupportInboxScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const { data: convs } = await supabase
      .from('conversations')
      .select('id, guest_id, updated_at, guest_profile:profiles!conversations_guest_id_fkey(first_name, last_name)')
      .eq('kind', AKWAHOME_SUPPORT_KIND)
      .order('updated_at', { ascending: false })
      .limit(200);
    const list = (convs as any[]) || [];
    const ids = list.map((c) => c.id);
    const last = new Map<string, any>();
    if (ids.length) {
      const { data: msgs } = await supabase
        .from('conversation_messages')
        .select('conversation_id, sender_id, message, created_at')
        .in('conversation_id', ids)
        .order('created_at', { ascending: false })
        .limit(1000);
      for (const m of (msgs as any[]) || []) if (!last.has(m.conversation_id)) last.set(m.conversation_id, m);
    }
    const out: Thread[] = list.map((c) => {
      const m = last.get(c.id);
      const p = c.guest_profile || {};
      return {
        id: c.id,
        guestId: c.guest_id,
        name: [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || 'Utilisateur',
        lastText: m?.message ? String(m.message).replace(/\s+/g, ' ') : 'Aucun message',
        lastAt: m?.created_at || c.updated_at,
        awaitingReply: !!m && m.sender_id === c.guest_id,
      };
    });
    out.sort((a, b) => Number(b.awaitingReply) - Number(a.awaitingReply) || String(b.lastAt).localeCompare(String(a.lastAt)));
    setThreads(out);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {}).finally(() => setLoading(false));
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load().catch(() => {});
    setRefreshing(false);
  };

  const waiting = threads.filter((t) => t.awaitingReply).length;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn} accessibilityLabel="Retour">
          <Ionicons name="arrow-back" size={24} color={INK} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Équipe AkwaHome</Text>
        <View style={styles.iconBtn} />
      </View>
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={GREEN} />
        </View>
      ) : (
        <FlatList
          data={threads}
          keyExtractor={(t) => t.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          ListHeaderComponent={
            <Text style={styles.intro}>
              {waiting > 0
                ? `${waiting} conversation(s) attendent une réponse.`
                : 'Les utilisateurs voient ces échanges sous le nom « Service AkwaHome ». Pour écrire à quelqu’un, ouvrez sa fiche dans Comptes & rôles.'}
            </Text>
          }
          ListEmptyComponent={<Text style={styles.empty}>Aucune conversation pour le moment.</Text>}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.card}
              activeOpacity={0.8}
              onPress={() => navigation.navigate('AdminSupportThread', { conversationId: item.id })}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{item.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.row}>
                  <Text style={[styles.name, item.awaitingReply && { fontWeight: '800' }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.when}>{fmtWhen(item.lastAt)}</Text>
                </View>
                <Text style={styles.preview} numberOfLines={1}>{item.lastText}</Text>
                {item.awaitingReply ? <Text style={styles.badge}>À répondre</Text> : null}
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 6,
    backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0',
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: INK },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  intro: { fontSize: 14, color: '#475569', lineHeight: 20, marginBottom: 12 },
  empty: { textAlign: 'center', color: MUTED, marginTop: 40, fontSize: 15 },
  card: {
    flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: '#fff', borderRadius: 14, padding: 14,
    marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0',
  },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#e8f2ea', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 18, fontWeight: '700', color: GREEN },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: INK },
  when: { fontSize: 12, color: MUTED },
  preview: { fontSize: 14, color: MUTED, marginTop: 2 },
  badge: {
    alignSelf: 'flex-start', marginTop: 6, fontSize: 12, fontWeight: '700', color: '#b45309', backgroundColor: '#fff7ed',
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden',
  },
});

export default AdminSupportInboxScreen;
