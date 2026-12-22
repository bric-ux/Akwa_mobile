import { fetchHasCohostAccess } from '../hooks/useCohosts';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { akwaHomeLogo } from '../utils/brandLogo';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
  Linking,
  Keyboard,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp, CommonActions } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RootStackParamList } from '../types';
import { supabase } from '../services/supabase';
import { useAuth } from '../services/AuthContext';
import EmailVerificationModal from '../components/EmailVerificationModal';
import PasswordResetModal from '../components/PasswordResetModal';
import PhoneNumberField from '../components/PhoneNumberField';
import { buildE164, E164_REGEX } from '../lib/phoneAuth';
import { AUTH_FORM_PLACEHOLDER_COLOR, authFormInputTextStyle } from '../lib/authFormInput';
import { getEdgeFunctionErrorMessage } from '../lib/edgeFunctionError';
import { useEmailVerification } from '../hooks/useEmailVerification';
import { useLanguage } from '../contexts/LanguageContext';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { runAfterInteractions } from '../utils/runAfterInteractions';
import { useToast } from '../contexts/ToastContext';

type AuthScreenRouteProp = RouteProp<RootStackParamList, 'Auth'>;

const AuthScrollView = Platform.OS === 'android' ? GestureScrollView : ScrollView;

const GREEN = '#2E7D32';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#d6dbe0';
const TERMS_URL = 'https://akwahome.com/terms';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_SECONDS = 45;

type Method = 'phone' | 'email';

/** +2250708123456 → +225 07 08 12 34 56 (autres pays : tel quel). */
const formatPhone = (e164: string) => {
  const m = /^\+225(\d{10})$/.exec(e164);
  return m ? `+225 ${m[1].replace(/(\d{2})(?=\d)/g, '$1 ')}` : e164;
};

/** Pas de contour orange du navigateur (aperçu web) : le cadre suffit. */
const NO_WEB_OUTLINE = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null;
/** start : une seule question. password : compte existant. code : SMS. details : nouveau compte. */
type Step = 'start' | 'password' | 'code' | 'details';
type CodePurpose = 'signup' | 'login' | 'reset';

/**
 * Connexion ou inscription en un seul parcours (même parcours que le site) :
 * on demande le numéro (ou l'e-mail), le serveur dit s'il a déjà un compte,
 * puis mot de passe (compte existant) ou code SMS + prénom, nom, mot de passe (nouveau).
 * Plus d'onglets Connexion / Inscription : impossible de créer un doublon par erreur.
 */
const AuthScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<AuthScreenRouteProp>();
  const { t } = useLanguage();
  const { returnTo, returnParams } = route.params || {};
  const { signIn, signUp, user: sessionUser, loading: sessionLoading } = useAuth();
  const { monthlyRental } = useFeatureFlags();
  const { showToast } = useToast();
  const { generateVerificationCode } = useEmailVerification();

  const [step, setStep] = useState<Step>('start');
  const [method, setMethod] = useState<Method>('phone');
  const [dial, setDial] = useState('+225');
  const [local, setLocal] = useState('');
  const [email, setEmail] = useState('');
  const [phoneE164, setPhoneE164] = useState('');
  const [knownName, setKnownName] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [codePurpose, setCodePurpose] = useState<CodePurpose>('signup');
  const [resendIn, setResendIn] = useState(0);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<{ email: string; firstName: string } | null>(null);
  const codeInputRef = useRef<any>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const goTo = (next: Step) => {
    setError(null);
    setShowPassword(false);
    setStep(next);
  };

  const handleBack = useCallback(() => {
    Keyboard.dismiss();
    if (step === 'password' || (step === 'code' && codePurpose !== 'reset' && codePurpose !== 'login')) {
      setPassword('');
      setCode('');
      goTo('start');
      return;
    }
    if (step === 'code') {
      setCode('');
      setPassword('');
      goTo('password');
      return;
    }
    if (step === 'details') {
      goTo(method === 'phone' ? 'code' : 'start');
      return;
    }
    runAfterInteractions(() => {
      if (navigation.canGoBack()) {
        navigation.goBack();
        return;
      }
      navigation.navigate('Home' as never);
    });
  }, [navigation, step, method, codePurpose]);

  /** Ferme la modale Auth puis active l’onglet Explorer sans reset de la pile. */
  const leaveAuthForExplorer = useCallback(() => {
    Keyboard.dismiss();
    setIsClosing(true);

    const focusExplorerTab = () => {
      navigation.dispatch(
        CommonActions.navigate({
          name: 'Home',
          params: { screen: 'HomeTab' },
          merge: true,
        }),
      );
    };

    requestAnimationFrame(() => {
      if (navigation.canGoBack()) {
        navigation.goBack();
        runAfterInteractions(focusExplorerTab);
        return;
      }
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [
            {
              name: 'Home',
              state: { index: 0, routes: [{ name: 'HomeTab' }] },
            },
          ],
        }),
      );
    });
  }, [navigation]);

  const navigateAfterLogin = useCallback(async () => {
    Keyboard.dismiss();

    if (returnTo && returnTo !== 'Auth') {
      setIsClosing(true);
      if (returnParams) {
        navigation.replace(returnTo as any, returnParams);
      } else {
        navigation.replace(returnTo as any);
      }
      return;
    }

    const preferredMode = await AsyncStorage.getItem('preferredMode');

    if (!preferredMode || preferredMode === 'traveler') {
      leaveAuthForExplorer();
      return;
    }

    const {
      data: { user: currentUser },
    } = await supabase.auth.getUser();
    if (!currentUser) {
      leaveAuthForExplorer();
      return;
    }

    try {
      if (preferredMode === 'host') {
        const [{ data: profile }, { data: properties }] = await Promise.all([
          supabase.from('profiles').select('is_host').eq('user_id', currentUser.id).single(),
          supabase.from('properties').select('id').eq('host_id', currentUser.id).limit(1),
        ]);
        const isHost =
          profile?.is_host || (properties && properties.length > 0) || (await fetchHasCohostAccess());
        if (isHost) {
          setIsClosing(true);
          navigation.reset({ index: 0, routes: [{ name: 'HostSpace' }] });
          return;
        }
        await AsyncStorage.setItem('preferredMode', 'traveler');
      } else if (preferredMode === 'vehicle') {
        const { data: vehicles } = await supabase
          .from('vehicles')
          .select('id')
          .eq('owner_id', currentUser.id)
          .limit(1);
        if (vehicles && vehicles.length > 0) {
          setIsClosing(true);
          navigation.reset({ index: 0, routes: [{ name: 'VehicleOwnerSpace' }] });
          return;
        }
        await AsyncStorage.setItem('preferredMode', 'traveler');
      } else if (monthlyRental && preferredMode === 'monthly_rental') {
        const { data: listings } = await supabase
          .from('monthly_rental_listings')
          .select('id')
          .eq('owner_id', currentUser.id)
          .limit(1);
        if (listings && listings.length > 0) {
          setIsClosing(true);
          navigation.reset({ index: 0, routes: [{ name: 'MonthlyRentalOwnerSpace' }] });
          return;
        }
        await AsyncStorage.setItem('preferredMode', 'traveler');
      }
    } catch (error) {
      console.error('Error checking preferred mode:', error);
    }

    leaveAuthForExplorer();
  }, [navigation, returnTo, returnParams, leaveAuthForExplorer]);

  // Déjà connecté en arrivant ici (retour arrière, ancien écran) : pas d'écran de connexion, on repart.
  const arrivalChecked = useRef(false);
  useEffect(() => {
    if (sessionLoading || arrivalChecked.current) return;
    arrivalChecked.current = true;
    if (!sessionUser) return;
    if (returnTo && returnTo !== 'Auth') {
      navigateAfterLogin();
    } else if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      leaveAuthForExplorer();
    }
  }, [sessionLoading, sessionUser, returnTo, navigateAfterLogin, navigation, leaveAuthForExplorer]);

  const failed = async (data: unknown, err: unknown, fallback: string) => {
    const msg = await getEdgeFunctionErrorMessage(data as any, err as any, fallback);
    // Erreur technique (réseau, serveur) : message simple plutôt que l'anglais brut.
    setError(/edge function|failed to|fetch|network/i.test(msg) ? t('flow.errGeneric') : msg);
  };

  const edgeFailed = (data: any, err: unknown) =>
    !!err || data?.success === false || (data && typeof data.error === 'string' && !!data.error);

  const sendCode = async (purpose: CodePurpose, phone = phoneE164) => {
    const { data, error: sendErr } = await supabase.functions.invoke('send-phone-otp', {
      body: { phone, purpose },
    });
    if (edgeFailed(data, sendErr)) {
      await failed(data, sendErr, t('flow.errGeneric'));
      return false;
    }
    setCodePurpose(purpose);
    setCode('');
    setResendIn(RESEND_SECONDS);
    return true;
  };

  /** Étape 1 : le numéro ou l'e-mail a-t-il déjà un compte ? */
  const handleContinue = async () => {
    setError(null);
    Keyboard.dismiss();
    let body: { phone: string } | { email: string };
    if (method === 'phone') {
      const e164 = buildE164(dial, local);
      if (!E164_REGEX.test(e164)) {
        setError(t('flow.errInvalidPhone'));
        return;
      }
      body = { phone: e164 };
    } else {
      const clean = email.trim().toLowerCase();
      if (!EMAIL_REGEX.test(clean)) {
        setError(t('flow.errInvalidEmail'));
        return;
      }
      setEmail(clean);
      body = { email: clean };
    }
    setLoading(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke('auth-lookup', { body });
      const res = data as { exists?: boolean; firstName?: string | null; phone?: string; error?: string } | null;
      if (fnErr || !res || typeof res.exists !== 'boolean') {
        await failed(data, fnErr, t('flow.errGeneric'));
        return;
      }
      const normalized = method === 'phone' ? res.phone || (body as { phone: string }).phone : '';
      setPhoneE164(normalized);
      if (res.exists) {
        setKnownName(res.firstName || null);
        setPassword('');
        goTo('password');
        return;
      }
      setKnownName(null);
      if (method === 'phone') {
        if (await sendCode('signup', normalized)) goTo('code');
      } else {
        goTo('details');
      }
    } catch {
      setError(t('flow.errGeneric'));
    } finally {
      setLoading(false);
    }
  };

  /** Compte existant : mot de passe. */
  const handleSignIn = async () => {
    setError(null);
    if (!password) {
      setError(t('flow.errPassword'));
      return;
    }
    setLoading(true);
    try {
      if (method === 'email') {
        try {
          await signIn(email, password);
        } catch {
          setError(t('flow.errWrongPassword'));
          return;
        }
      } else {
        const { data, error: resolveErr } = await supabase.functions.invoke('resolve-phone-email', {
          body: { phone: phoneE164, password },
        });
        const resolved = typeof (data as any)?.email === 'string' ? (data as any).email.trim() : '';
        if (resolveErr || !resolved) {
          await failed(data, resolveErr, t('flow.errWrongPassword'));
          return;
        }
        const { error: signErr } = await supabase.auth.signInWithPassword({ email: resolved, password });
        if (signErr) {
          setError(t('flow.errWrongPassword'));
          return;
        }
      }
      await navigateAfterLogin();
    } catch {
      setError(t('flow.errGeneric'));
    } finally {
      setLoading(false);
    }
  };

  /** « Recevoir un code par SMS à la place » ou « Oublié ? » (téléphone). */
  const startSmsFlow = async (purpose: 'login' | 'reset') => {
    setError(null);
    setLoading(true);
    try {
      if (await sendCode(purpose)) {
        setPassword('');
        goTo('code');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = () => {
    if (method === 'email') {
      setShowPasswordReset(true);
      return;
    }
    startSmsFlow('reset');
  };

  const handleResend = async () => {
    if (resendIn > 0 || loading) return;
    setError(null);
    setLoading(true);
    try {
      await sendCode(codePurpose);
    } finally {
      setLoading(false);
    }
  };

  /** Code SMS : inscription (on passe aux 3 champs), connexion directe ou nouveau mot de passe. */
  const handleCode = async () => {
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError(t('flow.errCode'));
      return;
    }
    if (codePurpose === 'signup') {
      goTo('details');
      return;
    }
    if (codePurpose === 'reset' && password.length < 8) {
      setError(t('flow.errPasswordShort'));
      return;
    }
    setLoading(true);
    try {
      const body =
        codePurpose === 'login'
          ? { phone: phoneE164, code, purpose: 'login' }
          : { phone: phoneE164, code, purpose: 'reset', newPassword: password };
      const { data, error: vErr } = await supabase.functions.invoke('verify-phone-otp', { body });
      if (edgeFailed(data, vErr)) {
        await failed(data, vErr, t('flow.errGeneric'));
        return;
      }
      if (codePurpose === 'login') {
        const tokenHash = (data as any)?.token_hash;
        const { error: otpErr } = tokenHash
          ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
          : { error: new Error('no token') };
        if (otpErr) {
          setError(t('flow.errGeneric'));
          return;
        }
      } else {
        const resolved = (data as any)?.email;
        const { error: signErr } = await supabase.auth.signInWithPassword({ email: resolved, password });
        if (signErr) {
          setError(t('flow.errGeneric'));
          return;
        }
      }
      await navigateAfterLogin();
    } catch {
      setError(t('flow.errGeneric'));
    } finally {
      setLoading(false);
    }
  };

  /** Nouveau compte : prénom, nom, mot de passe. */
  const handleCreate = async () => {
    setError(null);
    const fn = firstName.trim();
    const ln = lastName.trim();
    if (!fn || !ln) {
      setError(t('flow.errNames'));
      return;
    }
    if (password.length < 8) {
      setError(t('flow.errPasswordShort'));
      return;
    }
    // Inscription par e-mail : numéro obligatoire (hôte et AkwaHome doivent pouvoir joindre la personne).
    const signupPhone = method === 'email' ? buildE164(dial, local) : '';
    if (method === 'email' && !E164_REGEX.test(signupPhone)) {
      setError(t('flow.errInvalidPhone'));
      return;
    }
    setLoading(true);
    try {
      if (method === 'phone') {
        const { data, error: vErr } = await supabase.functions.invoke('verify-phone-otp', {
          body: { phone: phoneE164, code, purpose: 'signup', password, firstName: fn, lastName: ln },
        });
        if (edgeFailed(data, vErr) || !(data as any)?.email) {
          await failed(data, vErr, t('flow.errGeneric'));
          // Code faux ou expiré : on retourne le saisir.
          const msg = String((data as any)?.error || '');
          if (/code/i.test(msg)) {
            setCode('');
            setStep('code');
          }
          return;
        }
        await supabase.auth.signInWithPassword({ email: (data as any).email, password });
        await navigateAfterLogin();
        return;
      }

      const { data: taken } = await supabase.functions.invoke('auth-lookup', { body: { phone: signupPhone } });
      if ((taken as any)?.exists) {
        setError(t('flow.errPhoneTaken'));
        return;
      }
      await signUp(email, password, { first_name: fn, last_name: ln, phone: signupPhone, phone_e164: signupPhone });
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        // Profil créé par le déclencheur ; on complète au cas où.
        await supabase
          .from('profiles')
          .update({ first_name: fn, last_name: ln, email, phone: signupPhone, phone_e164: signupPhone })
          .eq('user_id', user.id);
      }
      const codeResult = await generateVerificationCode(email, fn);
      if (!codeResult.success) {
        setError(t('emailVerification.sendError'));
        return;
      }
      setPendingEmail({ email, firstName: fn });
    } catch (e: any) {
      setError(e?.message || t('flow.errGeneric'));
    } finally {
      setLoading(false);
    }
  };

  const openTerms = () => {
    Linking.openURL(TERMS_URL).catch(() => {});
  };

  if (isClosing) {
    return <View style={styles.container} />;
  }

  const switchMethod = () => {
    setError(null);
    setMethod((m) => (m === 'phone' ? 'email' : 'phone'));
  };

  const primary = (label: string, onPress: () => void) => (
    <TouchableOpacity
      style={[styles.primaryBtn, loading && styles.primaryBtnBusy]}
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
    >
      {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>{label}</Text>}
    </TouchableOpacity>
  );

  const errorLine = error ? <Text style={styles.errorText}>{error}</Text> : null;

  const passwordField = (opts: { autoFocus?: boolean; isNew?: boolean; onSubmit?: () => void }) => (
    <View style={styles.pwFrame}>
      <TextInput
        style={[styles.pwInput, authFormInputTextStyle, NO_WEB_OUTLINE]}
        value={password}
        onChangeText={setPassword}
        secureTextEntry={!showPassword}
        placeholder={opts.isNew ? t('flow.passwordHint') : ''}
        placeholderTextColor={AUTH_FORM_PLACEHOLDER_COLOR}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={opts.autoFocus}
        autoComplete={opts.isNew ? 'password-new' : 'password'}
        textContentType={opts.isNew ? 'newPassword' : 'password'}
        importantForAutofill="yes"
        returnKeyType="go"
        onSubmitEditing={opts.onSubmit}
      />
      <TouchableOpacity
        style={styles.eyeBtn}
        onPress={() => setShowPassword((v) => !v)}
        accessibilityLabel={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
      >
        <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={22} color={MUTED} />
      </TouchableOpacity>
    </View>
  );

  const identityChip = (
    <View style={styles.chip}>
      <Text style={styles.chipText} numberOfLines={1}>
        {method === 'phone' ? formatPhone(phoneE164) : email}
      </Text>
      <Text style={styles.chipDot}>·</Text>
      <TouchableOpacity onPress={() => { setPassword(''); setCode(''); goTo('start'); }} hitSlop={8}>
        <Text style={styles.chipLink}>{t('flow.edit')}</Text>
      </TouchableOpacity>
    </View>
  );

  const legal = (key: 'flow.legalContinue' | 'flow.legalCreate') => (
    <Text style={styles.legal}>
      {t(key)}{' '}
      <Text style={styles.legalLink} onPress={openTerms}>
        {t('flow.terms')}
      </Text>
      .
    </Text>
  );

  let body: React.ReactNode = null;

  if (step === 'start') {
    body = (
      <>
        <Image source={akwaHomeLogo} style={styles.logo} resizeMode="contain" />
        <Text style={styles.title}>{t('flow.title')}</Text>
        <Text style={styles.subtitle}>
          {method === 'phone' ? t('flow.subtitlePhone') : t('flow.subtitleEmail')}
        </Text>
        <Text style={styles.label}>{method === 'phone' ? t('flow.phoneLabel') : t('flow.emailLabel')}</Text>
        {method === 'phone' ? (
          <PhoneNumberField
            framed
            dial={dial}
            local={local}
            onDialChange={setDial}
            onLocalChange={(v) => {
              // Le trousseau iOS peut coller un e-mail dans ce champ : on bascule sur l'e-mail.
              if (v.includes('@')) {
                setEmail(v.trim());
                setMethod('email');
                return;
              }
              setLocal(v);
            }}
            onSubmitEditing={handleContinue}
          />
        ) : (
          <TextInput
            style={[styles.frameInput, authFormInputTextStyle, NO_WEB_OUTLINE]}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            importantForAutofill="yes"
            returnKeyType="next"
            onSubmitEditing={handleContinue}
          />
        )}
        {errorLine}
        {primary(t('flow.continue'), handleContinue)}
        <TouchableOpacity style={styles.linkBtn} onPress={switchMethod}>
          <Text style={styles.link}>{method === 'phone' ? t('flow.useEmail') : t('flow.usePhone')}</Text>
        </TouchableOpacity>
        <View style={styles.spacer} />
        {legal('flow.legalContinue')}
      </>
    );
  } else if (step === 'password') {
    body = (
      <>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{(knownName || '?').charAt(0).toUpperCase()}</Text>
        </View>
        <Text style={[styles.title, styles.titleTight]}>
          {knownName ? t('flow.welcomeBack', { name: knownName }) : t('flow.welcomeBackNoName')}
        </Text>
        {identityChip}
        <View style={styles.labelRow}>
          <Text style={[styles.label, styles.labelInRow]}>{t('flow.password')}</Text>
          <TouchableOpacity onPress={handleForgot} hitSlop={8} disabled={loading}>
            <Text style={styles.smallLink}>{t('flow.forgot')}</Text>
          </TouchableOpacity>
        </View>
        {passwordField({ autoFocus: true, onSubmit: handleSignIn })}
        {errorLine}
        {primary(t('flow.signIn'), handleSignIn)}
        {method === 'phone' ? (
          <TouchableOpacity style={styles.linkBtn} onPress={() => startSmsFlow('login')} disabled={loading}>
            <Text style={styles.link}>{t('flow.smsInstead')}</Text>
          </TouchableOpacity>
        ) : null}
      </>
    );
  } else if (step === 'code') {
    const digits = code.padEnd(6, ' ').split('');
    body = (
      <>
        <Text style={[styles.title, styles.titleTop]}>{t('flow.codeTitle')}</Text>
        <Text style={styles.subtitle}>{t('flow.codeSentTo', { phone: formatPhone(phoneE164) })}</Text>
        <Pressable style={styles.otpRow} onPress={() => codeInputRef.current?.focus()} accessibilityLabel={t('flow.codeTitle')}>
          {digits.map((d, i) => (
            <View key={i} style={[styles.otpBox, i === Math.min(code.length, 5) && styles.otpBoxActive]}>
              <Text style={styles.otpDigit}>{d.trim()}</Text>
            </View>
          ))}
          <TextInput
            ref={codeInputRef}
            style={styles.otpHidden}
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            maxLength={6}
            autoFocus
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            caretHidden
          />
        </Pressable>
        <TouchableOpacity onPress={handleResend} disabled={resendIn > 0 || loading} hitSlop={8}>
          <Text style={[styles.hint, resendIn <= 0 && styles.hintLink]}>
            {resendIn > 0 ? t('flow.resendIn', { s: String(resendIn) }) : t('flow.resend')}
          </Text>
        </TouchableOpacity>
        {codePurpose === 'reset' ? (
          <>
            <Text style={styles.label}>{t('flow.newPassword')}</Text>
            {passwordField({ isNew: true, onSubmit: handleCode })}
          </>
        ) : null}
        {errorLine}
        {primary(codePurpose === 'reset' ? t('flow.resetSubmit') : t('flow.continue'), handleCode)}
      </>
    );
  } else {
    body = (
      <>
        <Text style={[styles.title, styles.titleTop]}>{t('flow.createTitle')}</Text>
        {method === 'phone' ? (
          <View style={styles.verifiedRow}>
            <Ionicons name="checkmark" size={18} color={GREEN} />
            <Text style={styles.verifiedText}>{t('flow.verified')}</Text>
          </View>
        ) : (
          identityChip
        )}
        <View style={styles.nameRow}>
          <View style={styles.nameCol}>
            <Text style={[styles.label, styles.labelFirst]}>{t('flow.firstName')}</Text>
            <TextInput
              style={[styles.frameInput, styles.frameInputSoft, authFormInputTextStyle, NO_WEB_OUTLINE]}
              value={firstName}
              onChangeText={setFirstName}
              autoCapitalize="words"
              autoComplete="name-given"
              textContentType="givenName"
              autoFocus
            />
          </View>
          <View style={styles.nameCol}>
            <Text style={[styles.label, styles.labelFirst]}>{t('flow.lastName')}</Text>
            <TextInput
              style={[styles.frameInput, styles.frameInputSoft, authFormInputTextStyle, NO_WEB_OUTLINE]}
              value={lastName}
              onChangeText={setLastName}
              autoCapitalize="words"
              autoComplete="name-family"
              textContentType="familyName"
            />
          </View>
        </View>
        {method === 'email' ? (
          <>
            <Text style={styles.label}>{t('flow.phoneLabel')}</Text>
            <PhoneNumberField framed dial={dial} local={local} onDialChange={setDial} onLocalChange={setLocal} />
            <Text style={styles.phoneWhy}>{t('flow.phoneWhy')}</Text>
          </>
        ) : null}
        <Text style={styles.label}>{t('flow.password')}</Text>
        {passwordField({ isNew: true, onSubmit: handleCreate })}
        {errorLine}
        {primary(t('flow.create'), handleCreate)}
        <View style={styles.spacer} />
        {legal('flow.legalCreate')}
      </>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
        enabled={Platform.OS === 'ios'}
      >
        <AuthScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled={Platform.OS === 'android'}
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets={Platform.OS === 'android'}
        >
          <TouchableOpacity
            style={styles.backBtn}
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            hitSlop={8}
          >
            <Ionicons name={step === 'start' ? 'close' : 'chevron-back'} size={24} color={INK} />
          </TouchableOpacity>
          {body}
        </AuthScrollView>
      </KeyboardAvoidingView>

      {pendingEmail ? (
        <EmailVerificationModal
          visible
          email={pendingEmail.email}
          firstName={pendingEmail.firstName}
          onVerificationSuccess={() => {
            setPendingEmail(null);
            navigateAfterLogin();
          }}
          onClose={() => setPendingEmail(null)}
          canClose={false}
        />
      ) : null}

      <PasswordResetModal
        visible={showPasswordReset}
        onClose={() => setShowPasswordReset(false)}
        initialEmail={email}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 24, paddingBottom: 24 },
  backBtn: {
    width: 44,
    height: 44,
    marginLeft: -10,
    marginTop: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: 80, height: 80, marginTop: 8, marginLeft: -6 },
  title: { marginTop: 22, fontSize: 28, lineHeight: 34, fontWeight: '700', color: INK, letterSpacing: -0.4 },
  titleTop: { marginTop: 24 },
  titleTight: { marginTop: 16 },
  subtitle: { marginTop: 8, fontSize: 16, lineHeight: 23, color: MUTED },
  label: { marginTop: 26, marginBottom: 8, fontSize: 14, fontWeight: '600', color: INK },
  labelFirst: { marginTop: 0 },
  labelRow: { marginTop: 26, marginBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  labelInRow: { marginTop: 0, marginBottom: 0 },
  smallLink: { fontSize: 14, fontWeight: '600', color: INK, textDecorationLine: 'underline' },
  frameInput: {
    height: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: INK,
    paddingHorizontal: 16,
    fontSize: 17,
    backgroundColor: '#fff',
  },
  frameInputSoft: { borderColor: LINE },
  pwFrame: {
    height: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: INK,
    paddingLeft: 16,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  pwInput: { flex: 1, height: '100%', fontSize: 17, paddingVertical: 0 },
  eyeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  primaryBtn: {
    marginTop: 20,
    height: 56,
    borderRadius: 14,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnBusy: { opacity: 0.75 },
  primaryBtnText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  linkBtn: { marginTop: 20, alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 8 },
  link: { fontSize: 15, fontWeight: '600', color: INK, textDecorationLine: 'underline' },
  errorText: { marginTop: 10, fontSize: 14, color: '#b91c1c' },
  spacer: { flexGrow: 1, minHeight: 32 },
  legal: { fontSize: 13, lineHeight: 19, color: MUTED, textAlign: 'center' },
  legalLink: { color: '#475569', fontWeight: '600', textDecorationLine: 'underline' },
  avatar: {
    marginTop: 16,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#e8f2ea',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 24, fontWeight: '700', color: GREEN },
  chip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f1f5f9',
    borderRadius: 999,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  chipText: { fontSize: 15, color: '#334155', flexShrink: 1 },
  chipDot: { fontSize: 15, color: '#94a3b8' },
  chipLink: { fontSize: 15, fontWeight: '600', color: INK, textDecorationLine: 'underline' },
  otpRow: { marginTop: 28, flexDirection: 'row', justifyContent: 'space-between' },
  otpBox: {
    width: 48,
    height: 60,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: LINE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpBoxActive: { borderColor: INK, borderWidth: 2 },
  otpDigit: { fontSize: 24, fontWeight: '700', color: INK },
  otpHidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  hint: { marginTop: 16, fontSize: 14, color: MUTED },
  phoneWhy: { marginTop: 8, fontSize: 13, lineHeight: 18, color: '#475569' },
  hintLink: { color: INK, fontWeight: '600', textDecorationLine: 'underline' },
  verifiedRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  verifiedText: { fontSize: 16, fontWeight: '600', color: GREEN },
  nameRow: { marginTop: 26, flexDirection: 'row', gap: 12 },
  nameCol: { flex: 1, minWidth: 0 },
});

export default AuthScreen;
