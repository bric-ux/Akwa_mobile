import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../services/supabase';
import { useAuth } from '../services/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import PhoneNumberField from './PhoneNumberField';
import { buildE164, E164_REGEX } from '../lib/phoneAuth';
import { useUserProfile } from '../hooks/useUserProfile';

const GREEN = '#2E7D32';
/** « Plus tard » (voyageurs) : jusqu'au prochain lancement de l'app. */
const snoozed = new Set<string>();

/**
 * Comptes sans numéro : fenêtre après la connexion.
 * Hôtes : obligatoire (pas de « Plus tard »). Voyageurs : « Plus tard » possible.
 */
const PhoneRequiredPrompt: React.FC<{ suppressed?: boolean }> = ({ suppressed = false }) => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { refreshProfile } = useUserProfile();
  const [need, setNeed] = useState<null | { host: boolean }>(null);
  const [dial, setDial] = useState('+225');
  const [local, setLocal] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNeed(null);
    if (!user?.id) return;
    let alive = true;
    // Laisser l'écran de connexion se fermer avant d'ouvrir la fenêtre.
    const timer = setTimeout(async () => {
      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('phone, phone_e164, is_host')
          .eq('user_id', user.id)
          .maybeSingle();
        if (!alive || !prof) return;
        const p = prof as { phone?: string | null; phone_e164?: string | null; is_host?: boolean | null };
        if ((p.phone_e164 || '').trim() || (p.phone || '').trim()) return;
        let host = p.is_host === true;
        if (!host) {
          const [props, vehs] = await Promise.all([
            supabase.from('properties').select('id', { count: 'exact', head: true }).eq('host_id', user.id),
            supabase.from('vehicles').select('id', { count: 'exact', head: true }).eq('owner_id', user.id),
          ]);
          host = (props.count ?? 0) > 0 || (vehs.count ?? 0) > 0;
        }
        if (!alive || (!host && snoozed.has(user.id))) return;
        setNeed({ host });
      } catch {
        /* réseau : on réessaiera au prochain lancement */
      }
    }, 2500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [user?.id]);

  const later = () => {
    if (need?.host || !user?.id) return;
    snoozed.add(user.id);
    setNeed(null);
  };

  const save = async () => {
    if (!user?.id) return;
    setError(null);
    const e164 = buildE164(dial, local);
    if (!E164_REGEX.test(e164)) {
      setError(t('flow.errInvalidPhone'));
      return;
    }
    setSaving(true);
    const { error: upErr } = await supabase
      .from('profiles')
      .update({ phone: e164, phone_e164: e164 })
      .eq('user_id', user.id);
    setSaving(false);
    if (!upErr) {
      setNeed(null);
      refreshProfile().catch(() => {});
      return;
    }
    setError((upErr as any)?.code === '23505' ? t('phonePrompt.taken') : t('phonePrompt.error'));
  };

  const visible = !!need && !suppressed;
  if (!visible) return null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={later} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: 24 + insets.bottom }]} accessibilityViewIsModal>
          <View style={styles.grabber} />
          <View style={styles.icon}>
            <Ionicons name="phone-portrait-outline" size={26} color={GREEN} />
          </View>
          <Text style={styles.title} accessibilityRole="header">
            {t('phonePrompt.title')}
          </Text>
          <Text style={styles.body}>{need?.host ? t('phonePrompt.host') : t('phonePrompt.guest')}</Text>
          <Text style={styles.label}>{t('flow.phoneLabel')}</Text>
          <PhoneNumberField
            framed
            dial={dial}
            local={local}
            onDialChange={setDial}
            onLocalChange={setLocal}
            onSubmitEditing={save}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <TouchableOpacity
            style={[styles.primary, (!local.trim() || saving) && styles.primaryDisabled]}
            onPress={save}
            disabled={!local.trim() || saving}
            accessibilityRole="button"
          >
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{t('phonePrompt.save')}</Text>}
          </TouchableOpacity>
          {!need?.host ? (
            <TouchableOpacity style={styles.later} onPress={later} accessibilityRole="button">
              <Text style={styles.laterText}>{t('phonePrompt.later')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#d6dbe0' },
  icon: {
    marginTop: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#e8f2ea',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { marginTop: 16, fontSize: 24, fontWeight: '700', color: '#0f172a' },
  body: { marginTop: 8, fontSize: 16, lineHeight: 24, color: '#475569' },
  label: { marginTop: 20, marginBottom: 8, fontSize: 14, fontWeight: '600', color: '#0f172a' },
  error: { marginTop: 8, fontSize: 14, color: '#e11d48', fontWeight: '500' },
  primary: {
    marginTop: 20,
    height: 56,
    borderRadius: 14,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryDisabled: { opacity: 0.5 },
  primaryText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  later: { marginTop: 8, height: 48, alignItems: 'center', justifyContent: 'center' },
  laterText: { color: '#475569', fontSize: 16, fontWeight: '600' },
});

export default PhoneRequiredPrompt;
