import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { NavigationContainerRefWithCurrent } from '@react-navigation/native';
import { useAuth } from '../services/AuthContext';
import { supabase } from '../services/supabase';

export type AnnouncementSlide =
  | { kind: 'intro'; eyebrow: string; title: string; text: string; items: { icon: string; label: string }[] }
  | {
      kind: 'feature';
      icon: string;
      color: string;
      eyebrow: string;
      title: string;
      text: string;
      steps: string[];
      note?: string;
      cta?: { label: string; path: string };
    };

export type Announcement = { id: string; title: string; slides: AnnouncementSlide[] };

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  users: 'people-outline',
  car: 'car-outline',
  key: 'key-outline',
};
const iconFor = (name: string) => ICONS[name] ?? 'sparkles-outline';
const SITE = 'https://akwahome.com';
const db = supabase as any;

/** Contenu du tuto (aussi utilisé pour l'aperçu dans l'admin). */
export function AnnouncementSlides({
  announcement,
  onClose,
  onCta,
}: {
  announcement: Announcement;
  onClose: () => void;
  onCta?: (path: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const slides = announcement.slides;
  const slide = slides[index];
  const last = index === slides.length - 1;

  return (
    <View>
      <View style={styles.topRow}>
        <View style={styles.dots}>
          {slides.map((_, i) => (
            <View key={i} style={[styles.dot, i === index && styles.dotOn]} />
          ))}
        </View>
        <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Fermer">
          <Ionicons name="close" size={20} color="#94a3b8" />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={{ paddingBottom: 4 }}>
        {slide.kind === 'intro' ? (
          <>
            <Text style={[styles.eyebrow, { color: '#ea580c' }]}>{slide.eyebrow.toUpperCase()}</Text>
            <Text style={styles.title}>{slide.title}</Text>
            <Text style={styles.text}>{slide.text}</Text>
            <View style={{ marginTop: 18, gap: 8 }}>
              {slide.items.map((item, i) => (
                <TouchableOpacity key={item.label} style={styles.item} onPress={() => setIndex(i + 1)} activeOpacity={0.7}>
                  <View style={styles.itemIcon}>
                    <Ionicons name={iconFor(item.icon)} size={17} color="#334155" />
                  </View>
                  <Text style={styles.itemLabel}>{item.label}</Text>
                  <Ionicons name="arrow-forward" size={16} color="#cbd5e1" />
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : (
          <>
            <View style={styles.featureHead}>
              <View style={[styles.featureIcon, { backgroundColor: `${slide.color}14` }]}>
                <Ionicons name={iconFor(slide.icon)} size={21} color={slide.color} />
              </View>
              <Text style={[styles.eyebrow, { color: slide.color, marginTop: 0 }]}>{slide.eyebrow.toUpperCase()}</Text>
            </View>
            <Text style={styles.title}>{slide.title}</Text>
            <Text style={styles.text}>{slide.text}</Text>
            <View style={{ marginTop: 14, gap: 10 }}>
              {slide.steps.map((step, i) => (
                <View key={i} style={styles.step}>
                  <View style={[styles.stepNum, { backgroundColor: slide.color }]}>
                    <Text style={styles.stepNumText}>{i + 1}</Text>
                  </View>
                  <Text style={styles.stepText}>{step}</Text>
                </View>
              ))}
            </View>
            {slide.note ? (
              <View style={styles.note}>
                <Ionicons name="checkmark" size={14} color="#059669" style={{ marginTop: 1 }} />
                <Text style={styles.noteText}>{slide.note}</Text>
              </View>
            ) : null}
            {slide.cta && onCta ? (
              <TouchableOpacity onPress={() => onCta(slide.cta!.path)} style={{ marginTop: 12 }}>
                <Text style={styles.cta}>{slide.cta.label}</Text>
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {index > 0 ? (
          <TouchableOpacity style={styles.back} onPress={() => setIndex(index - 1)} accessibilityLabel="Précédent">
            <Ionicons name="arrow-back" size={18} color="#475569" />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.next} onPress={() => (last ? onClose() : setIndex(index + 1))} activeOpacity={0.85}>
          <Text style={styles.nextText}>{last ? 'C’est parti' : index === 0 ? 'Découvrir' : 'Suivant'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Affiche une fois la dernière annonce publiée à l'utilisateur connecté. */
export default function FeatureAnnouncementModal({
  navigationRef,
}: {
  navigationRef: NavigationContainerRefWithCurrent<any>;
}) {
  const { user } = useAuth();
  const [routeName, setRouteName] = useState('');
  useEffect(() => {
    const update = () => setRouteName(navigationRef.getCurrentRoute()?.name ?? '');
    update();
    return navigationRef.addListener('state', update);
  }, [navigationRef]);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [open, setOpen] = useState(false);

  // Pas pendant la connexion, un paiement ou dans l'admin.
  const quiet = !routeName || /^(Auth|Admin|Payment|Wave|Stripe|GroupPayment|CodeVerification)/.test(routeName);

  useEffect(() => {
    if (!user || quiet || announcement) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const { data, error } = await db.rpc('my_unseen_announcement');
      const row = !error && Array.isArray(data) ? data[0] : null;
      if (cancelled || !row || !Array.isArray(row.slides) || row.slides.length === 0) return;
      setAnnouncement(row as Announcement);
      setOpen(true);
    }, 2000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, quiet, announcement]);

  const close = useCallback(() => {
    setOpen(false);
    // .then() : sans lui, Supabase n'envoie pas la requête (la vue est aussi enregistrée côté serveur).
    if (announcement) {
      db.rpc('mark_announcement_seen', { p_announcement_id: announcement.id }).then(
        () => undefined,
        () => undefined,
      );
    }
  }, [announcement]);

  const openPath = useCallback(
    (path: string) => {
      close();
      if (path.startsWith('/host')) {
        if (navigationRef.isReady()) (navigationRef as any).navigate('MyProperties');
      } else {
        void Linking.openURL(`${SITE}${path}`);
      }
    },
    [close, navigationRef],
  );

  if (!announcement) return null;
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <AnnouncementSlides announcement={announcement} onClose={close} onCta={openPath} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', padding: 18 },
  sheet: { backgroundColor: '#fff', borderRadius: 20, maxHeight: '88%', overflow: 'hidden' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 18 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#e2e8f0' },
  dotOn: { width: 22, backgroundColor: '#0f172a' },
  body: { paddingHorizontal: 22, paddingTop: 14 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 1.4, marginTop: 4 },
  title: { fontSize: 22, fontWeight: '700', color: '#0f172a', marginTop: 8, lineHeight: 28 },
  text: { fontSize: 15, color: '#475569', marginTop: 6, lineHeight: 21 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  itemIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  itemLabel: { flex: 1, fontSize: 14, fontWeight: '500', color: '#0f172a' },
  featureHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: 12 },
  stepNum: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepNumText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  stepText: { flex: 1, fontSize: 14, color: '#334155', lineHeight: 20 },
  note: { flexDirection: 'row', gap: 8, backgroundColor: '#f8fafc', borderRadius: 10, padding: 10, marginTop: 14 },
  noteText: { flex: 1, fontSize: 12, color: '#475569', lineHeight: 17 },
  cta: { fontSize: 14, fontWeight: '600', color: '#0f172a', textDecorationLine: 'underline' },
  footer: { flexDirection: 'row', gap: 8, paddingHorizontal: 22, paddingTop: 14, paddingBottom: 20 },
  back: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  next: { flex: 1, height: 46, borderRadius: 14, backgroundColor: '#0f172a', alignItems: 'center', justifyContent: 'center' },
  nextText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
