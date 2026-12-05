import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { HOME_EXPLORE_HORIZONTAL_GUTTER } from '../../constants/homeExploreLayout';

type Props = { onPress: () => void };

const SHARES = [
  { name: 'Awa', paid: 'Wave' },
  { name: 'Koffi', paid: 'carte' },
  { name: 'Mariam', paid: 'Wave' },
  { name: 'Yao', paid: null },
] as const;
const SHARE = 95000;
const fcfa = (n: number) => `${n.toLocaleString('fr-FR')} FCFA`;

/** Accueil : payer à plusieurs / Le Plan, montré par une cagnotte d'exemple plutôt qu'expliqué. */
export default function HomeGroupPlanBanner({ onPress }: Props) {
  const { t } = useLanguage();
  const paidCount = SHARES.filter((s) => s.paid).length;
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('home.plan.title')}</Text>
      <Text style={styles.desc}>{t('home.plan.desc')}</Text>
      <Text style={styles.refund}>{t('home.plan.refund')}</Text>

      {/* 1. Le lien part dans le groupe WhatsApp */}
      <View style={styles.chat}>
        <Text style={styles.chatGroup}>{t('home.plan.story.group')}</Text>
        <View style={styles.bubbleMe}>
          <Text style={[styles.bubbleName, { color: '#1F7A5C' }]}>Awa</Text>
          <Text style={styles.bubbleText}>{t('home.plan.story.msg')}</Text>
          <Text style={styles.bubbleLink} numberOfLines={1}>akwahome.com/payer/K7Q2MA</Text>
          <Text style={styles.bubbleTime}>18:02</Text>
        </View>
        <View style={styles.bubbleThem}>
          <Text style={[styles.bubbleName, { color: '#B0457A' }]}>Koffi</Text>
          <Text style={styles.bubbleText}>{t('home.plan.story.reply')}</Text>
          <Text style={styles.bubbleTime}>18:05</Text>
        </View>
      </View>

      {/* 2. La cagnotte se remplit */}
      <View style={styles.card}>
        <View style={styles.head}>
          <Image source={require('../../../assets/images/plages-assinie.jpg')} style={styles.photo} />
          <View style={{ flex: 1 }}>
            <Text style={styles.small}>{t('home.plan.exOrganizer')}</Text>
            <Text style={styles.cardTitle} numberOfLines={1}>{t('home.plan.exTitle')}</Text>
            <Text style={styles.small} numberOfLines={1}>{t('home.plan.exItems')}</Text>
          </View>
        </View>
        <View style={styles.progressBox}>
          <View style={styles.row}>
            <Text style={styles.collected}>{fcfa(SHARE * paidCount)}</Text>
            <Text style={styles.muted}>
              {t('home.plan.exOf')} {fcfa(SHARE * SHARES.length)}
            </Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${(paidCount / SHARES.length) * 100}%` }]} />
          </View>
        </View>
        {SHARES.map((s, i) => (
          <View key={s.name} style={[styles.row, styles.share, i === 0 && { borderTopWidth: 0 }]}>
            <Text style={styles.name}>{s.name}</Text>
            <Text style={styles.muted}>{fcfa(SHARE)}</Text>
            <Text style={[styles.status, s.paid ? styles.paid : styles.waiting]}>
              {s.paid ? `${t('home.plan.exPaid')} · ${s.paid}` : t('home.plan.exWaiting')}
            </Text>
          </View>
        ))}
      </View>
      {/* 3. C'est réservé */}
      <View style={styles.notif}>
        <View style={styles.notifIcon}>
          <Ionicons name="checkmark" size={16} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.notifHead}>
            <Text style={styles.notifApp}>AKWAHOME</Text>
            <Text style={styles.notifApp}>20:14</Text>
          </View>
          <Text style={styles.notifTitle}>{t('home.plan.story.notifTitle')}</Text>
          <Text style={styles.notifBody}>{t('home.plan.story.notifBody')}</Text>
        </View>
      </View>

      <Text style={styles.caption}>{t('home.plan.exCaption')}</Text>

      <TouchableOpacity onPress={onPress} accessibilityRole="button" style={styles.ctaWrap}>
        <Text style={styles.cta}>{t('home.plan.cta')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  chat: { marginTop: 18, backgroundColor: '#EFEAE2', borderRadius: 6, padding: 10, gap: 8 },
  chatGroup: { fontSize: 11, color: '#64748b', textAlign: 'center', fontWeight: '500' },
  bubbleMe: { alignSelf: 'flex-end', width: '90%', backgroundColor: '#D9FDD3', borderRadius: 8, borderTopRightRadius: 0, padding: 9 },
  bubbleThem: { alignSelf: 'flex-start', width: '60%', backgroundColor: '#fff', borderRadius: 8, borderTopLeftRadius: 0, padding: 9 },
  bubbleName: { fontSize: 11, fontWeight: '700' },
  bubbleText: { fontSize: 13, color: '#1e293b', lineHeight: 18, marginTop: 2 },
  bubbleLink: { fontSize: 13, color: '#027EB5', textDecorationLine: 'underline', marginTop: 3 },
  bubbleTime: { fontSize: 10, color: '#64748b', alignSelf: 'flex-end', marginTop: 3 },
  notif: {
    flexDirection: 'row', gap: 10, marginTop: 12, backgroundColor: '#fff', borderRadius: 10, padding: 12,
    borderWidth: 1, borderColor: '#e2e8f0', shadowColor: '#0f172a', shadowOpacity: 0.12, shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 }, elevation: 3,
  },
  notifIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#2E7D32', alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  notifHead: { flexDirection: 'row', justifyContent: 'space-between' },
  notifApp: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  notifTitle: { fontSize: 13, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  notifBody: { fontSize: 12, color: '#475569', lineHeight: 17 },
  wrap: { paddingHorizontal: HOME_EXPLORE_HORIZONTAL_GUTTER, paddingVertical: 24 },
  title: { fontSize: 22, lineHeight: 27, fontWeight: '800', color: '#0f172a' },
  desc: { fontSize: 15, lineHeight: 22, color: '#475569', marginTop: 10 },
  refund: { fontSize: 13, lineHeight: 19, color: '#64748b', marginTop: 8 },
  card: {
    marginTop: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 6,
    shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 2,
  },
  head: { flexDirection: 'row', gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' },
  photo: { width: 52, height: 52 },
  small: { fontSize: 12, color: '#64748b' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginVertical: 1 },
  progressBox: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  collected: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  muted: { fontSize: 13, color: '#64748b' },
  track: { height: 6, backgroundColor: '#f1f5f9', marginTop: 8 },
  fill: { height: 6, backgroundColor: '#2E7D32' },
  share: { marginHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  name: { fontSize: 14, color: '#1e293b', width: 64 },
  status: { fontSize: 13, width: 96, textAlign: 'right' },
  paid: { color: '#2E7D32' },
  waiting: { color: '#94a3b8' },
  caption: { fontSize: 12, color: '#94a3b8', textAlign: 'center', marginTop: 10 },
  ctaWrap: { alignSelf: 'flex-start', marginTop: 16, borderBottomWidth: 1, borderBottomColor: '#cbd5e1', paddingBottom: 3 },
  cta: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
});
