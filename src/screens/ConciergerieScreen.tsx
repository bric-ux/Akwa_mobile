import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../services/AuthContext';
import { useUserProfile } from '../hooks/useUserProfile';
import { useLanguage } from '../contexts/LanguageContext';
import { supabase } from '../services/supabase';
import { isPhonePseudoEmail } from '../lib/displayContact';

const ACCENT = '#2E7D32';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e5e7eb';

const residencePhoto = require('../../assets/images/conciergerie-residence.jpg');

const PLAN_KEYS = ['Basique', 'Premium', 'Luxe'] as const;
type PlanKey = (typeof PLAN_KEYS)[number];

// Formule à partir de laquelle chaque service est inclus (0 = Basique, 1 = Premium, 2 = Luxe)
const PLAN_ROWS: Array<[string, number]> = [
  ['concierge.row.checkin', 0],
  ['concierge.row.messages', 0],
  ['concierge.row.calendar', 0],
  ['concierge.row.cleaning', 1],
  ['concierge.row.pricing', 1],
  ['concierge.row.report', 1],
  ['concierge.row.photos', 2],
  ['concierge.row.decor', 2],
  ['concierge.row.dedicated', 2],
  ['concierge.row.onsite', 2],
  ['concierge.row.admin', 2],
];
const SERVICES = ['welcome', 'cleaning', 'calendar', 'followup'] as const;
const STEPS = ['1', '2', '3'] as const;

type FormState = {
  name: string;
  phone: string;
  email: string;
  propertyLocation: string;
  message: string;
  selectedPlan: PlanKey | '';
};

const emptyForm = (): FormState => ({
  name: '',
  phone: '',
  email: '',
  propertyLocation: '',
  message: '',
  selectedPlan: '',
});

const ConciergerieScreen: React.FC = () => {
  const navigation = useNavigation();
  const { t } = useLanguage();
  const scrollViewRef = useRef<ScrollView>(null);
  const formY = useRef(0);
  const sendingRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const { user } = useAuth();
  const { profile, loading: profileLoading } = useUserProfile();
  const [formData, setFormData] = useState<FormState>(emptyForm);

  const planLabel = (k: PlanKey) =>
    k === 'Basique'
      ? t('concierge.planBasic')
      : k === 'Premium'
        ? t('concierge.planPremium')
        : t('concierge.planLuxury');

  useEffect(() => {
    if (!user || !profile || profileLoading) return;
    const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
    const accountEmail = profile.email || user.email || '';
    setFormData((prev) => ({
      ...prev,
      name: prev.name || fullName,
      phone: prev.phone || profile.phone || '',
      email: prev.email || (accountEmail && !isPhonePseudoEmail(accountEmail) ? accountEmail : ''),
    }));
  }, [user, profile, profileLoading]);

  const scrollToForm = () => {
    scrollViewRef.current?.scrollTo({ y: Math.max(0, formY.current - 8), animated: true });
  };

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async () => {
    if (sendingRef.current) return;
    const name = formData.name.trim();
    const phone = formData.phone.trim();
    const email = formData.email.trim();
    if (!name || !phone) {
      Alert.alert(t('concierge.missingFields'), t('concierge.v2.missingDesc'));
      return;
    }
    if (!/^[0-9+\-\s()]{8,}$/.test(phone)) {
      Alert.alert(t('concierge.invalidContact'), t('concierge.invalidPhone'));
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      Alert.alert(t('concierge.invalidContact'), t('concierge.invalidEmail'));
      return;
    }

    sendingRef.current = true;
    setLoading(true);
    try {
      const { data: emailData, error: emailError } = await supabase.functions.invoke('send-email', {
        body: {
          type: 'conciergerie_request',
          to: 'accueil@akwahome.com',
          data: {
            clientName: name,
            clientEmail: email || 'Non renseigné',
            clientPhone: phone,
            contactMethod: 'Téléphone',
            propertyType: 'Non spécifié',
            numberOfRooms: 'Non spécifié',
            surface: 'Non spécifié',
            propertyLocation: formData.propertyLocation.trim() || 'Non spécifié',
            characteristics: 'Non spécifié',
            selectedPlan: formData.selectedPlan || 'Non spécifié',
            needs: 'Aucun besoin spécifié',
            message: formData.message.trim() || 'Aucun message',
            submittedAt: new Date().toLocaleString('fr-FR'),
            requestId: null,
          },
        },
      });
      if (emailError) throw new Error(emailError.message || "Erreur lors de l'envoi");
      if (emailData?.error) throw new Error(emailData.error.message || "Erreur lors de l'envoi");
      setSent(true);
      setFormData(emptyForm());
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : t('concierge.errorDesc');
      Alert.alert(t('concierge.error'), message);
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  };

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Home' as never);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={goBack} style={styles.headerBtn} hitSlop={8}>
          <Ionicons name="arrow-back" size={24} color={INK} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('concierge.title')}</Text>
        <View style={styles.headerBtn} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <ScrollView
          ref={scrollViewRef}
          style={styles.flex}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
        >
          {/* En-tête */}
          <View style={styles.hero}>
            <Text style={styles.heroTitle}>{t('concierge.v2.title')}</Text>
            <Text style={styles.heroLead}>{t('concierge.v2.lead')}</Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={scrollToForm} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>{t('concierge.v2.cta')}</Text>
            </TouchableOpacity>
            <Text style={styles.note}>{t('concierge.v2.ctaNote')}</Text>
            <Image
              source={residencePhoto}
              style={styles.heroPhoto}
              resizeMode="cover"
              accessibilityLabel={t('concierge.v2.photoAlt')}
            />
          </View>

          {/* Ce qu'on fait pour vous */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('concierge.v2.servicesTitle')}</Text>
            {SERVICES.map((k) => (
              <View key={k} style={styles.service}>
                <Text style={styles.serviceTitle}>{t(`concierge.v2.service.${k}`)}</Text>
                <Text style={styles.body}>{t(`concierge.v2.service.${k}Desc`)}</Text>
              </View>
            ))}
          </View>

          {/* Formules */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('concierge.plansTitle')}</Text>
            <Text style={[styles.body, styles.sectionLead]}>{t('concierge.v2.plansNote')}</Text>
            <View style={styles.table}>
              <View style={[styles.tr, styles.thead]}>
                <Text style={[styles.tdLabel, styles.th]}>{t('concierge.v2.service')}</Text>
                {PLAN_KEYS.map((k) => (
                  <Text key={k} style={[styles.tdCell, styles.thPlan]} numberOfLines={1} adjustsFontSizeToFit>
                    {planLabel(k)}
                  </Text>
                ))}
              </View>
              {PLAN_ROWS.map(([key, from], idx) => (
                <View key={key} style={[styles.tr, idx > 0 && styles.trBorder]}>
                  <Text style={styles.tdLabel}>{t(key)}</Text>
                  {PLAN_KEYS.map((k, i) => (
                    <View key={k} style={styles.tdCell}>
                      {i >= from ? (
                        <Ionicons name="checkmark" size={17} color={ACCENT} accessibilityLabel={t('concierge.v2.included')} />
                      ) : (
                        <Ionicons name="remove" size={15} color="#cbd5e1" accessibilityLabel={t('concierge.v2.notIncluded')} />
                      )}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </View>

          {/* Comment ça se passe */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('concierge.v2.stepsTitle')}</Text>
            {STEPS.map((n) => (
              <View key={n} style={styles.step}>
                <Text style={styles.stepNum}>{n}</Text>
                <View style={styles.flex}>
                  <Text style={styles.serviceTitle}>{t(`concierge.v2.step${n}`)}</Text>
                  <Text style={styles.body}>{t(`concierge.v2.step${n}Desc`)}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* Formulaire court */}
          <View
            style={[styles.section, styles.formSection]}
            onLayout={(e) => {
              formY.current = e.nativeEvent.layout.y;
            }}
          >
            <Text style={styles.sectionTitle}>{t('concierge.v2.formTitle')}</Text>
            <Text style={[styles.body, styles.sectionLead]}>{t('concierge.v2.formSubtitle')}</Text>

            {sent ? (
              <View style={styles.sentBox}>
                <Ionicons name="checkmark-circle" size={22} color={ACCENT} />
                <View style={styles.flex}>
                  <Text style={styles.serviceTitle}>{t('concierge.sentTitle')}</Text>
                  <Text style={styles.body}>{t('concierge.sentDesc')}</Text>
                </View>
              </View>
            ) : (
              <>
                <Text style={styles.label}>{t('concierge.v2.name')}</Text>
                <TextInput
                  style={styles.input}
                  value={formData.name}
                  onChangeText={(v) => update('name', v)}
                  autoComplete="name"
                  textContentType="name"
                  placeholderTextColor="#94a3b8"
                />

                <Text style={styles.label}>{t('concierge.v2.phone')}</Text>
                <TextInput
                  style={styles.input}
                  value={formData.phone}
                  onChangeText={(v) => update('phone', v)}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  textContentType="telephoneNumber"
                  placeholder={t('concierge.phonePlaceholder')}
                  placeholderTextColor="#94a3b8"
                />

                <Text style={styles.label}>{t('concierge.v2.location')}</Text>
                <TextInput
                  style={styles.input}
                  value={formData.propertyLocation}
                  onChangeText={(v) => update('propertyLocation', v)}
                  placeholder={t('concierge.v2.locationPlaceholder')}
                  placeholderTextColor="#94a3b8"
                />

                <Text style={styles.label}>{t('concierge.v2.plan')}</Text>
                <View style={styles.chips}>
                  {(['', ...PLAN_KEYS] as Array<PlanKey | ''>).map((k) => {
                    const active = formData.selectedPlan === k;
                    return (
                      <TouchableOpacity
                        key={k || 'none'}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => update('selectedPlan', k)}
                        activeOpacity={0.8}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {k ? planLabel(k) : t('concierge.v2.planUnsure')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={styles.label}>{t('concierge.v2.email')}</Text>
                <TextInput
                  style={styles.input}
                  value={formData.email}
                  onChangeText={(v) => update('email', v)}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  textContentType="emailAddress"
                  placeholderTextColor="#94a3b8"
                />

                <Text style={styles.label}>{t('concierge.v2.message')}</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={formData.message}
                  onChangeText={(v) => update('message', v)}
                  placeholder={t('concierge.v2.messagePlaceholder')}
                  placeholderTextColor="#94a3b8"
                  multiline
                  textAlignVertical="top"
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, styles.submitBtn, loading && styles.btnDisabled]}
                  onPress={handleSubmit}
                  disabled={loading}
                  activeOpacity={0.85}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>{t('concierge.v2.cta')}</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
  },
  headerBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '600', color: INK },
  scrollContent: { paddingBottom: 40 },
  hero: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 26 },
  heroTitle: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: INK, letterSpacing: -0.3 },
  heroLead: { marginTop: 12, fontSize: 16, lineHeight: 24, color: '#475569' },
  primaryBtn: {
    marginTop: 20,
    height: 50,
    borderRadius: 10,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  btnDisabled: { opacity: 0.7 },
  note: { marginTop: 10, fontSize: 13, color: MUTED, textAlign: 'center' },
  heroPhoto: { marginTop: 22, width: '100%', height: 230, borderRadius: 14, backgroundColor: '#f1f5f9' },
  section: {
    paddingHorizontal: 20,
    paddingVertical: 26,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: LINE,
  },
  sectionTitle: { fontSize: 21, fontWeight: '700', color: INK, marginBottom: 14 },
  sectionLead: { marginTop: -6, marginBottom: 16 },
  body: { fontSize: 15, lineHeight: 22, color: '#475569' },
  service: { borderLeftWidth: 2, borderLeftColor: ACCENT, paddingLeft: 14, marginBottom: 16 },
  serviceTitle: { fontSize: 16, fontWeight: '600', color: INK, marginBottom: 3 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: LINE, borderRadius: 12, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 12 },
  trBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#f1f5f9' },
  thead: { backgroundColor: '#f8fafc' },
  th: { color: MUTED, fontWeight: '500' },
  tdLabel: { flex: 1, fontSize: 14, lineHeight: 19, color: '#334155', paddingRight: 6 },
  tdCell: { width: 62, alignItems: 'center', textAlign: 'center' },
  thPlan: { fontSize: 13, fontWeight: '600', color: INK },
  step: { flexDirection: 'row', gap: 14, marginBottom: 16 },
  stepNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: ACCENT,
    color: ACCENT,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 24,
    overflow: 'hidden',
  },
  formSection: { backgroundColor: '#f8fafc' },
  label: { fontSize: 14, fontWeight: '500', color: INK, marginBottom: 6, marginTop: 12 },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: '#d8dee6',
    borderRadius: 10,
    paddingHorizontal: 14,
    fontSize: 16,
    color: INK,
    backgroundColor: '#fff',
  },
  textArea: { height: 100, paddingTop: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#d8dee6',
    backgroundColor: '#fff',
  },
  chipActive: { borderColor: INK, backgroundColor: INK },
  chipText: { fontSize: 14, color: '#334155' },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  submitBtn: { marginTop: 22 },
  sentBox: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: LINE,
    backgroundColor: '#fff',
  },
});

export default ConciergerieScreen;
