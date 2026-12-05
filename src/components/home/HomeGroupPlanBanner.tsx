import React from 'react';
import { ImageBackground, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { HOME_EXPLORE_HORIZONTAL_GUTTER } from '../../constants/homeExploreLayout';

type Props = { onPress: () => void };

const PEOPLE = [
  { i: 'A', paid: true, c: '#1F7A5C' },
  { i: 'K', paid: true, c: '#B0457A' },
  { i: 'M', paid: true, c: '#C2410C' },
  { i: 'Y', paid: false, c: '#475569' },
];

/** Accueil : Le Plan en une carte (cagnotte d'exemple) et un vrai bouton vers « Monte ton Plan ». */
export default function HomeGroupPlanBanner({ onPress }: Props) {
  const { t } = useLanguage();
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{t('home.plan.title')}</Text>
      <Text style={styles.desc}>{t('home.plan.short')}</Text>

      <TouchableOpacity activeOpacity={0.92} onPress={onPress} style={styles.card}>
        <ImageBackground source={require('../../../assets/images/plan-plage-assinie.jpg')} style={styles.photo} imageStyle={{ borderRadius: 16 }}>
          <View style={styles.shade} />
          <View style={styles.panel}>
            <Text style={styles.organizer}>{t('home.plan.exOrganizer')}</Text>
            <Text style={styles.cardTitle}>{t('home.plan.exTitle')}</Text>
            <Text style={styles.items} numberOfLines={1}>
              {t('home.plan.exItems')}
            </Text>
            <View style={styles.peopleRow}>
              <View style={{ flexDirection: 'row' }}>
                {PEOPLE.map((p, idx) => (
                  <View
                    key={p.i}
                    style={[
                      styles.avatar,
                      idx > 0 && { marginLeft: -8 },
                      p.paid ? { backgroundColor: p.c } : styles.avatarWaiting,
                    ]}
                  >
                    <Text style={styles.avatarText}>{p.i}</Text>
                    {p.paid && (
                      <View style={styles.tick}>
                        <Ionicons name="checkmark" size={10} color="#fff" />
                      </View>
                    )}
                  </View>
                ))}
              </View>
              <Text style={styles.paidText}>{t('home.plan.mPaid')}</Text>
            </View>
            <View style={styles.track}>
              <View style={styles.fill} />
            </View>
          </View>
        </ImageBackground>
      </TouchableOpacity>

      <TouchableOpacity onPress={onPress} accessibilityRole="button" activeOpacity={0.85} style={styles.cta}>
        <Text style={styles.ctaText}>{t('home.plan.cta')}</Text>
        <Ionicons name="arrow-forward" size={20} color="#fff" />
      </TouchableOpacity>
      <Text style={styles.hint}>{t('home.plan.ctaHint')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: HOME_EXPLORE_HORIZONTAL_GUTTER, paddingVertical: 24 },
  title: { fontSize: 22, lineHeight: 27, fontWeight: '800', color: '#0f172a' },
  desc: { fontSize: 15, lineHeight: 21, color: '#475569', marginTop: 6 },
  card: {
    marginTop: 16, borderRadius: 16, backgroundColor: '#0f172a',
    shadowColor: '#0f172a', shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
  photo: { height: 230, justifyContent: 'flex-end' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 16 },
  panel: { padding: 14, backgroundColor: 'rgba(0,0,0,0.55)', borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  organizer: { fontSize: 12, color: 'rgba(255,255,255,0.75)' },
  cardTitle: { fontSize: 18, fontWeight: '800', color: '#fff' },
  items: { fontSize: 13, color: 'rgba(255,255,255,0.85)' },
  peopleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  avatar: {
    width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'rgba(0,0,0,0.35)',
  },
  avatarWaiting: { backgroundColor: 'rgba(255,255,255,0.12)', borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.7)' },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  tick: {
    position: 'absolute', right: -3, bottom: -3, width: 16, height: 16, borderRadius: 8, backgroundColor: '#2E7D32',
    alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(0,0,0,0.35)',
  },
  paidText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 8, overflow: 'hidden' },
  fill: { width: '75%', height: 6, borderRadius: 3, backgroundColor: '#4ADE80' },
  cta: {
    marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#2E7D32', borderRadius: 14, paddingVertical: 16,
    shadowColor: '#2E7D32', shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4,
  },
  ctaText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  hint: { fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 8 },
});
