import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../services/AuthContext';
import { supabase } from '../../services/supabase';
import { AnnouncementSlides, type Announcement } from '../FeatureAnnouncementModal';
import { adminSendPushNotifications, fetchPushNotificationRecipients } from '../../utils/adminPushNotifications';

const db = supabase as any;

type Row = Announcement & {
  push_title: string;
  push_body: string;
  published_at: string | null;
  push_sent_at: string | null;
  push_delivered: number | null;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Admin › Notifications push : publier le tuto « Nouveautés » et prévenir tout le monde. */
export default function AdminAnnouncementCard() {
  const { user } = useAuth();
  const [row, setRow] = useState<Row | null>(null);
  const [views, setViews] = useState(0);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await db
      .from('feature_announcements')
      .select('id, title, slides, push_title, push_body, published_at, push_sent_at, push_delivered')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    setRow((data as Row) ?? null);
    if (data?.id) {
      const { count } = await db
        .from('feature_announcement_views')
        .select('user_id', { count: 'exact', head: true })
        .eq('announcement_id', data.id);
      setViews(count ?? 0);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const publish = () => {
    if (!row) return;
    Alert.alert('Publier le tuto pour tous ?', 'Chaque utilisateur connecté verra la fenêtre une fois, sur le site et dans l’app.', [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Publier',
        onPress: async () => {
          setBusy(true);
          const { error } = await db
            .from('feature_announcements')
            .update({ published_at: new Date().toISOString(), published_by: user?.id ?? null })
            .eq('id', row.id);
          setBusy(false);
          if (error) Alert.alert('Publication impossible', error.message);
          void load();
        },
      },
    ]);
  };

  const sendPush = () => {
    if (!row) return;
    Alert.alert(
      'Envoyer la notification à tous ?',
      'Une notification push part vers tous les utilisateurs qui les ont activées. Elle ne peut pas être annulée.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Envoyer',
          onPress: async () => {
            setBusy(true);
            try {
              const recipients = (await fetchPushNotificationRecipients()).filter((r) => r.push_ready);
              const result = await adminSendPushNotifications({
                userIds: recipients.map((r) => r.user_id),
                title: row.push_title,
                body: row.push_body,
                type: 'feature_announcement',
                data: { announcementId: row.id },
                supportMessage: false,
              });
              await db
                .from('feature_announcements')
                .update({ push_sent_at: new Date().toISOString(), push_delivered: result.delivered })
                .eq('id', row.id);
              Alert.alert('Notification envoyée', `${result.delivered} envoyée(s)`);
              void load();
            } catch (e) {
              Alert.alert('Envoi impossible', e instanceof Error ? e.message : 'Réessayez.');
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  if (!row) return null;
  const published = !!row.published_at;
  const sent = !!row.push_sent_at;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.headIcon}>
          <Ionicons name="megaphone-outline" size={20} color="#ea580c" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Annonce des nouveautés</Text>
          <Text style={styles.sub}>
            Tuto en fenêtre, vu une fois par chaque utilisateur connecté (site et app).
          </Text>
        </View>
      </View>

      <View style={styles.stats}>
        <Text style={styles.stat}>
          Fenêtre : {published ? `publiée le ${fmt(row.published_at!)}` : 'pas encore publiée'}
        </Text>
        <Text style={styles.stat}>
          Push : {sent ? `${row.push_delivered ?? 0} envoyée(s) le ${fmt(row.push_sent_at!)}` : 'pas encore envoyée'}
        </Text>
        <Text style={styles.stat}>Vue par {views} utilisateur(s)</Text>
      </View>

      <View style={styles.pushPreview}>
        <Text style={styles.pushTitle}>{row.push_title}</Text>
        <Text style={styles.pushBody}>{row.push_body}</Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity style={styles.secondary} onPress={() => setPreview(true)}>
          <Text style={styles.secondaryText}>Aperçu du tuto</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.secondary, (busy || published) && styles.disabled]} disabled={busy || published} onPress={publish}>
          <Text style={styles.secondaryText}>{published ? 'Tuto publié' : 'Publier le tuto'}</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={[styles.primary, (busy || !published || sent) && styles.disabled]}
        disabled={busy || !published || sent}
        onPress={sendPush}
      >
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{sent ? 'Notification envoyée' : 'Envoyer la notification à tous'}</Text>}
      </TouchableOpacity>
      {!published ? <Text style={styles.hint}>Publiez d’abord le tuto : la notification y renvoie.</Text> : null}

      <Modal visible={preview} transparent animationType="fade" onRequestClose={() => setPreview(false)}>
        <Pressable style={styles.backdrop} onPress={() => setPreview(false)}>
          <Pressable style={styles.sheet} onPress={() => undefined}>
            <AnnouncementSlides announcement={row} onClose={() => setPreview(false)} />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', padding: 14, marginBottom: 16, gap: 12 },
  head: { flexDirection: 'row', gap: 12 },
  headIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#fff7ed', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 13, color: '#64748b', marginTop: 2 },
  stats: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, gap: 3 },
  stat: { fontSize: 13, color: '#334155' },
  pushPreview: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, padding: 10 },
  pushTitle: { fontSize: 14, fontWeight: '600', color: '#0f172a' },
  pushBody: { fontSize: 13, color: '#64748b', marginTop: 2 },
  actions: { flexDirection: 'row', gap: 8 },
  secondary: { flex: 1, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  secondaryText: { fontSize: 14, fontWeight: '500', color: '#0f172a' },
  primary: { backgroundColor: '#0f172a', borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  hint: { fontSize: 12, color: '#64748b' },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 18 },
  sheet: { backgroundColor: '#fff', borderRadius: 20, maxHeight: '88%', overflow: 'hidden' },
});
