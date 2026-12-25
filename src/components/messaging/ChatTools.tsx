import React, { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../services/supabase';
import { getPricesForDateBatch } from '../../utils/priceCalculator';
import { MAX_MEDIA_PER_SEND, attachmentFallbackText, pickMessageMedia, uploadMessageAttachment } from '../../lib/messageAttachments';
import type { MessageExtra } from '../../hooks/useMessaging';

type Send = (text: string, extra: MessageExtra) => Promise<void>;

/** Bandeau en haut des discussions voyageur / hôte. */
export function ProtectionBanner({ viewerIsGuest }: { viewerIsGuest: boolean }) {
  return (
    <View style={styles.banner}>
      <Ionicons name="shield-checkmark-outline" size={16} color="#1f5f2a" style={{ marginTop: 1 }} />
      <Text style={styles.bannerText}>
        {viewerIsGuest
          ? 'Paiement protégé : réservez et échangez sur AkwaHome pour être remboursé si le logement n’est pas conforme. Le numéro de l’hôte s’affiche dans votre réservation dès qu’elle est confirmée.'
          : 'Restez sur AkwaHome : vos réservations, vos versements et vos recours ne sont garantis qu’ici. Envoyez photos et vidéos directement dans la discussion.'}
      </Text>
    </View>
  );
}

/** Bouton trombone : ajoute des photos / vidéos à la sélection (envoyées avec le bouton Envoyer). */
export function AttachButton({ onPick, remaining, disabled }: {
  onPick: (assets: ImagePickerAsset[]) => void;
  remaining: number;
  disabled?: boolean;
}) {
  const press = async () => {
    if (remaining <= 0) {
      Alert.alert('Maximum atteint', `${MAX_MEDIA_PER_SEND} photos ou vidéos par envoi.`);
      return;
    }
    try {
      const assets = await pickMessageMedia(remaining);
      if (assets.length) onPick(assets);
    } catch (e) {
      Alert.alert('Galerie indisponible', e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <TouchableOpacity onPress={press} disabled={disabled} style={styles.iconBtn} accessibilityLabel="Ajouter des photos ou des vidéos">
      <Ionicons name="attach" size={24} color="#555" />
    </TouchableOpacity>
  );
}

/** Sélection en attente, au-dessus de la zone de saisie : miniatures avec croix pour retirer. */
export function PendingMediaTray({ items, onRemove, uploading }: {
  items: ImagePickerAsset[];
  onRemove: (index: number) => void;
  uploading?: { done: number; total: number } | null;
}) {
  if (!items.length) return null;
  return (
    <View style={styles.tray}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}>
        {items.map((a, i) => (
          <View key={`${a.uri}-${i}`} style={styles.thumbWrap}>
            {a.type === 'video' ? (
              <View style={[styles.thumb, styles.videoThumb]}>
                <Ionicons name="play" size={22} color="#fff" />
                {a.duration ? <Text style={styles.duration}>{Math.round(a.duration / 1000)} s</Text> : null}
              </View>
            ) : (
              <Image source={{ uri: a.uri }} style={styles.thumb} />
            )}
            {!uploading ? (
              <TouchableOpacity style={styles.remove} onPress={() => onRemove(i)} hitSlop={8} accessibilityLabel="Retirer">
                <Ionicons name="close" size={14} color="#fff" />
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
      </ScrollView>
      {uploading ? (
        <Text style={styles.trayInfo}>Envoi {Math.min(uploading.done + 1, uploading.total)} / {uploading.total}…</Text>
      ) : (
        <Text style={styles.trayInfo}>{items.length} sélectionné{items.length > 1 ? 's' : ''} · touchez Envoyer</Text>
      )}
    </View>
  );
}

/** Envoie la sélection, une pièce jointe par message. Renvoie le nombre envoyé. */
export async function sendPendingMedia(
  conversationId: string,
  userId: string,
  items: ImagePickerAsset[],
  onSend: Send,
  onProgress?: (done: number) => void,
): Promise<number> {
  let done = 0;
  for (const asset of items) {
    const up = await uploadMessageAttachment(conversationId, userId, asset);
    await onSend(attachmentFallbackText(up.kind), {
      message_type: up.kind,
      file_url: up.url,
      file_name: up.name,
      file_size: up.size,
      metadata: { path: up.path },
    });
    done += 1;
    onProgress?.(done);
  }
  return done;
}

type HostListing = { id: string; title: string; price_per_night: number | null; location_label: string | null };
const fmt = (n: number) => new Intl.NumberFormat('fr-FR').format(n).replace(/\u202f/g, ' ');

/** Côté hôte : proposer un de ses logements, réservable en un clic par le voyageur. */
export function ProposeListingButton({ hostId, onSend, disabled }: { hostId: string; onSend: Send; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<HostListing[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const start = async () => {
    setOpen(true);
    setPicked(null);
    setNote('');
    if (items) return;
    const { data } = await supabase
      .from('properties')
      .select('id, title, price_per_night, location_label')
      .eq('host_id', hostId)
      .eq('is_active', true)
      .eq('hidden_by_admin', false)
      .order('created_at', { ascending: false })
      .limit(50);
    const rows = (data || []) as HostListing[];
    // Prix du jour : prix personnalisé s'il y en a un, sinon prix de base.
    const prices = await getPricesForDateBatch(
      rows.map((r) => r.id),
      new Date(),
      new Map(rows.map((r) => [r.id, r.price_per_night || 0])),
    );
    setItems(rows.map((r) => ({ ...r, price_per_night: r.price_per_night ? prices.get(r.id) ?? r.price_per_night : r.price_per_night })));
  };

  const send = async () => {
    const item = items?.find((i) => i.id === picked);
    if (!item) return;
    setSending(true);
    try {
      const price = item.price_per_night ? ` · ${fmt(item.price_per_night)} FCFA / nuit` : '';
      await onSend(`🏠 Je vous propose : ${item.title}${price}`, {
        message_type: 'listing',
        metadata: { property_id: item.id, ...(note.trim() ? { note: note.trim().slice(0, 300) } : {}) },
      });
      setOpen(false);
    } catch (e) {
      Alert.alert('Envoi impossible', e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <TouchableOpacity onPress={start} disabled={disabled} style={styles.iconBtn} accessibilityLabel="Proposer un logement">
        <Ionicons name="home-outline" size={22} color="#555" />
      </TouchableOpacity>
      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Proposer un logement</Text>
              <TouchableOpacity onPress={() => setOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            <Text style={styles.sheetHint}>Le voyageur reçoit une carte avec la photo, le prix et un bouton pour réserver.</Text>
            {items === null ? (
              <ActivityIndicator style={{ marginVertical: 24 }} />
            ) : (
              <FlatList
                style={{ maxHeight: 320 }}
                data={items}
                keyExtractor={(i) => i.id}
                ListEmptyComponent={<Text style={styles.sheetHint}>Aucun logement en ligne.</Text>}
                renderItem={({ item }) => (
                  <TouchableOpacity onPress={() => setPicked(item.id)} style={[styles.row, picked === item.id && styles.rowOn]}>
                    <Text style={styles.rowTitle}>{item.title}</Text>
                    <Text style={styles.rowMeta}>
                      {[item.location_label, item.price_per_night ? `${fmt(item.price_per_night)} FCFA / nuit` : null].filter(Boolean).join(' · ')}
                    </Text>
                  </TouchableOpacity>
                )}
              />
            )}
            <TextInput value={note} onChangeText={setNote} placeholder="Un mot pour le voyageur (facultatif)" maxLength={300} multiline style={styles.note} />
            <TouchableOpacity onPress={send} disabled={!picked || sending} style={[styles.cta, (!picked || sending) && { opacity: 0.5 }]}>
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.ctaText}>Envoyer la proposition</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', gap: 8, backgroundColor: '#eef7ef', borderBottomWidth: 1, borderBottomColor: '#d6ecd8', paddingHorizontal: 14, paddingVertical: 8 },
  bannerText: { flex: 1, fontSize: 12.5, lineHeight: 18, color: '#1f5f2a' },
  tray: { backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#eee', paddingTop: 10, paddingBottom: 6 },
  thumbWrap: { width: 72, height: 72 },
  thumb: { width: 72, height: 72, borderRadius: 10, backgroundColor: '#eee' },
  videoThumb: { backgroundColor: '#222', alignItems: 'center', justifyContent: 'center' },
  duration: { position: 'absolute', bottom: 4, right: 6, color: '#fff', fontSize: 11, fontWeight: '600' },
  remove: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.75)', alignItems: 'center', justifyContent: 'center' },
  trayInfo: { fontSize: 12, color: '#777', paddingHorizontal: 12, paddingTop: 6 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, paddingBottom: 32, gap: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: '#1a1a1a' },
  sheetHint: { fontSize: 13.5, color: '#666' },
  row: { borderWidth: 1, borderColor: '#e5e5e5', borderRadius: 10, padding: 12, marginBottom: 8 },
  rowOn: { borderColor: '#2E7D32', backgroundColor: '#eef7ef' },
  rowTitle: { fontSize: 15, fontWeight: '600', color: '#1a1a1a' },
  rowMeta: { fontSize: 13, color: '#777', marginTop: 2 },
  note: { borderWidth: 1, borderColor: '#e5e5e5', borderRadius: 10, padding: 10, minHeight: 56, fontSize: 14 },
  cta: { height: 48, borderRadius: 10, backgroundColor: '#2E7D32', alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
