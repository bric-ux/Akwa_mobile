import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { HOME_EXPLORE_HORIZONTAL_GUTTER } from '../../constants/homeExploreLayout';

type Props = { onPress: () => void };

/** Accueil : met en avant le paiement à plusieurs et « Le Plan » (logement + voiture avec chauffeur). */
export default function HomeGroupPlanBanner({ onPress }: Props) {
  const { t } = useLanguage();
  const steps: { icon: keyof typeof Ionicons.glyphMap; title: string; desc: string }[] = [
    { icon: 'home-outline', title: t('home.plan.step1'), desc: t('home.plan.step1Desc') },
    { icon: 'car-sport-outline', title: t('home.plan.step2'), desc: t('home.plan.step2Desc') },
    { icon: 'share-social-outline', title: t('home.plan.step3'), desc: t('home.plan.step3Desc') },
  ];
  return (
    <View style={styles.wrap}>
      <View style={styles.card}>
        <View style={styles.glow} />
        <View style={styles.kicker}>
          <View style={styles.dot} />
          <Text style={styles.kickerText}>{t('home.plan.kicker').toUpperCase()}</Text>
        </View>
        <Text style={styles.title}>{t('home.plan.title')}</Text>
        <Text style={styles.desc}>{t('home.plan.desc')}</Text>

        <View style={styles.steps}>
          {steps.map((s, i) => (
            <View key={i} style={styles.step}>
              <View style={styles.num}>
                <Text style={styles.numText}>{i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.stepHead}>
                  <Ionicons name={s.icon} size={14} color="#A5D6A7" />
                  <Text style={styles.stepTitle}>{s.title}</Text>
                </View>
                <Text style={styles.stepDesc}>{s.desc}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.guarantee}>
          <Ionicons name="shield-checkmark-outline" size={16} color="#A5D6A7" />
          <Text style={styles.guaranteeText}>{t('home.plan.guarantee')}</Text>
        </View>

        <TouchableOpacity style={styles.cta} onPress={onPress} activeOpacity={0.85} accessibilityRole="button">
          <Text style={styles.ctaText}>{t('home.plan.cta')}</Text>
          <Ionicons name="arrow-forward" size={16} color="#14301A" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: HOME_EXPLORE_HORIZONTAL_GUTTER, paddingVertical: 16 },
  card: { backgroundColor: '#14301A', borderRadius: 14, padding: 20, overflow: 'hidden' },
  glow: {
    position: 'absolute', right: -60, top: -60, width: 180, height: 180, borderRadius: 90,
    backgroundColor: 'rgba(46,125,50,0.45)',
  },
  kicker: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 4,
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#A5D6A7' },
  kickerText: { color: '#A5D6A7', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: '#fff', fontSize: 24, fontWeight: '800', lineHeight: 29, marginTop: 12 },
  desc: { color: 'rgba(255,255,255,0.82)', fontSize: 14, lineHeight: 20, marginTop: 8 },
  steps: { gap: 8, marginTop: 16 },
  step: {
    flexDirection: 'row', gap: 12, padding: 12, borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  num: { width: 28, height: 28, borderRadius: 6, backgroundColor: '#2E7D32', alignItems: 'center', justifyContent: 'center' },
  numText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepTitle: { color: '#fff', fontWeight: '700', fontSize: 14 },
  stepDesc: { color: 'rgba(255,255,255,0.7)', fontSize: 12, lineHeight: 17, marginTop: 2 },
  guarantee: { flexDirection: 'row', gap: 8, marginTop: 14 },
  guaranteeText: { flex: 1, color: 'rgba(255,255,255,0.72)', fontSize: 12, lineHeight: 17 },
  cta: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: '#fff', borderRadius: 8, paddingVertical: 12, marginTop: 16,
  },
  ctaText: { color: '#14301A', fontWeight: '700', fontSize: 15 },
});
