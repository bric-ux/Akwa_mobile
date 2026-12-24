import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { useAuth } from '../services/AuthContext';
import { sendPushToUser } from '../services/pushNotificationService';
import { PUSH_TYPE_MESSAGE } from '../services/pushNavigation';
import { AKWAHOME_SUPPORT_KIND, AKWAHOME_SUPPORT_TITLE } from '../constants/supportMessaging';
import type { RootStackParamList } from '../types';

/**
 * Une conversation « Équipe AkwaHome » vue par l'équipe.
 * L'utilisateur voit « Service AkwaHome » ; ici chaque message de l'équipe porte le prénom de son auteur.
 */

type Msg = { id: string; sender_id: string; message: string; created_at: string };

const INK = '#0f172a';
const MUTED = '#64748b';
const GREEN = '#2E7D32';

const AdminSupportThreadScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<RootStackParamList, 'AdminSupportThread'>>();
  const { user } = useAuth();
  const [conversationId, setConversationId] = useState<string | null>(route.params?.conversationId || null);
  const [guestId, setGuestId] = useState<string | null>(route.params?.userId || null);
  const [guestName, setGuestName] = useState('Utilisateur');
  const [names, setNames] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<Msg>>(null);

  // Ouverture depuis une fiche utilisateur : retrouve (ou prépare) le fil de cette personne.
  const resolveConversation = useCallback(async (): Promise<string | null> => {
    if (conversationId) return conversationId;
    if (!guestId) return null;
    const { data } = await supabase
      .from('conversations')
      .select('id')
      .eq('kind', AKWAHOME_SUPPORT_KIND)
      .eq('guest_id', guestId)
      .order('created_at', { ascending: true })
      .limit(1);
    const id = (data as any[])?.[0]?.id || null;
    if (id) setConversationId(id);
    return id;
  }, [conversationId, guestId]);

  const load = useCallback(async () => {
    const id = await resolveConversation();
    let gid = guestId;
    if (id) {
      const { data: conv } = await supabase.from('conversations').select('guest_id').eq('id', id).maybeSingle();
      gid = (conv as any)?.guest_id || gid;
      if (gid && gid !== guestId) setGuestId(gid);
      const { data: msgs } = await supabase
        .from('conversation_messages')
        .select('id, sender_id, message, created_at')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true })
        .limit(500);
      const list = (msgs as Msg[]) || [];
      setMessages(list);
      // Messages de l'utilisateur lus par l'équipe (pastille et « vu » côté utilisateur).
      void (supabase as any).rpc('admin_mark_support_read', { p_conversation_id: id }).then(() => {}, () => {});
      const ids = Array.from(new Set([gid, ...list.map((m) => m.sender_id)].filter(Boolean))) as string[];
      if (ids.length) {
        const { data: profs } = await supabase.from('profiles').select('user_id, first_name, last_name').in('user_id', ids);
        const map: Record<string, string> = {};
        for (const p of (profs as any[]) || []) {
          map[p.user_id] = [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || 'Utilisateur';
        }
        setNames(map);
        if (gid && map[gid]) setGuestName(map[gid]);
      }
    } else if (gid) {
      const { data: p } = await supabase.from('profiles').select('first_name, last_name').eq('user_id', gid).maybeSingle();
      setGuestName([p?.first_name, p?.last_name].filter(Boolean).join(' ').trim() || 'Utilisateur');
    }
  }, [resolveConversation, guestId]);

  useEffect(() => {
    load().catch(() => {}).finally(() => setLoading(false));
    // Rafraîchit pendant que le fil est ouvert, pour voir arriver les réponses.
    const timer = setInterval(() => load().catch(() => {}), 10000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (messages.length) setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 50);
  }, [messages.length]);

  const send = async () => {
    const body = text.trim();
    if (!body || !user || sending) return;
    setSending(true);
    try {
      let id = await resolveConversation();
      if (!id) {
        if (!guestId) throw new Error('Utilisateur introuvable');
        const { data: created, error } = await supabase
          .from('conversations')
          .insert({ kind: AKWAHOME_SUPPORT_KIND, host_id: user.id, guest_id: guestId, property_id: null } as any)
          .select('id')
          .single();
        if (error) {
          id = await resolveConversation();
          if (!id) throw error;
        } else {
          id = (created as any).id;
          setConversationId(id);
        }
      }
      const { error: insErr } = await supabase
        .from('conversation_messages')
        .insert({ conversation_id: id, sender_id: user.id, message: body, message_type: 'text' } as any);
      if (insErr) throw insErr;
      await supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString(), last_message: body } as any)
        .eq('id', id as string);
      setText('');
      if (guestId) {
        const preview = body.length > 120 ? `${body.slice(0, 117)}…` : body;
        sendPushToUser(guestId, AKWAHOME_SUPPORT_TITLE, preview, { type: PUSH_TYPE_MESSAGE, conversationId: id }).catch(
          () => {},
        );
      }
      await load();
    } catch (e: any) {
      Alert.alert('Message non envoyé', e?.message || 'Réessayez dans un instant.');
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.iconBtn} accessibilityLabel="Retour">
          <Ionicons name="arrow-back" size={24} color={INK} />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>{guestName}</Text>
          <Text style={styles.headerSub}>Il voit vos messages signés « Service AkwaHome »</Text>
        </View>
        <View style={styles.iconBtn} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={GREEN} />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(m) => m.id}
            contentContainerStyle={{ padding: 16, paddingBottom: 12 }}
            ListEmptyComponent={<Text style={styles.empty}>Écrivez le premier message.</Text>}
            renderItem={({ item }) => {
              const fromUser = item.sender_id === guestId;
              const author = fromUser ? guestName : `${(names[item.sender_id] || 'Équipe').split(' ')[0]} · équipe`;
              return (
                <View style={[styles.bubbleWrap, fromUser ? styles.left : styles.right]}>
                  <Text style={styles.author}>{author}</Text>
                  <View style={[styles.bubble, fromUser ? styles.bubbleUser : styles.bubbleTeam]}>
                    <Text style={[styles.msg, !fromUser && { color: '#fff' }]}>{item.message}</Text>
                  </View>
                  <Text style={styles.time}>
                    {new Date(item.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              );
            }}
          />
        )}
        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Écrire au nom de l’équipe AkwaHome…"
            placeholderTextColor="#94a3b8"
            multiline
            maxLength={2000}
          />
          <TouchableOpacity
            style={[styles.sendBtn, (!text.trim() || sending) && { opacity: 0.5 }]}
            onPress={send}
            disabled={!text.trim() || sending}
            accessibilityLabel="Envoyer"
          >
            {sending ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send" size={20} color="#fff" />}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6,
    backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e2e8f0',
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: INK },
  headerSub: { fontSize: 12, color: MUTED },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', color: MUTED, marginTop: 40, fontSize: 15 },
  bubbleWrap: { marginBottom: 12, maxWidth: '82%' },
  left: { alignSelf: 'flex-start' },
  right: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  author: { fontSize: 12, color: MUTED, marginBottom: 3 },
  bubble: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleUser: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' },
  bubbleTeam: { backgroundColor: GREEN },
  msg: { fontSize: 15, color: INK, lineHeight: 21 },
  time: { fontSize: 11, color: '#94a3b8', marginTop: 3 },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10, backgroundColor: '#fff',
    borderTopWidth: 1, borderTopColor: '#e2e8f0',
  },
  input: {
    flex: 1, minHeight: 44, maxHeight: 120, borderWidth: 1.5, borderColor: '#d6dbe0', borderRadius: 22,
    paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, fontSize: 15, color: INK,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
});

export default AdminSupportThreadScreen;
