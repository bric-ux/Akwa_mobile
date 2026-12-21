import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Alert, Image, Animated, ActivityIndicator } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { getOptimizedSupabaseImageUrl } from '../utils/media';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect, useRoute, CommonActions } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { useUserProfile, clearProfileCache } from '../hooks/useUserProfile';
import { useOnboardingStaff } from '../hooks/useOnboardingStaff';
import { useAuth } from '../services/AuthContext';
import { useIdentityVerification } from '../hooks/useIdentityVerification';
import IdentityVerificationAlert from '../components/IdentityVerificationAlert';
import { useEmailVerification } from '../hooks/useEmailVerification';
import EmailVerificationModal from '../components/EmailVerificationModal';
import { useHostApplications } from '../hooks/useHostApplications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLanguage } from '../contexts/LanguageContext';
import { useVehicles } from '../hooks/useVehicles';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { HOST_COLORS, VEHICLE_COLORS, MONTHLY_RENTAL_COLORS, TRAVELER_COLORS, HOTEL_COLORS } from '../constants/colors';
import { APP_VERSION } from '../constants/appVersion';
import BottomNavigationBar from '../components/BottomNavigationBar';
import ProfileLoadingSkeleton from '../components/ProfileLoadingSkeleton';
import {
  displayEmailOrPhone,
  getProfileContactEmail,
  isPhonePseudoEmail,
} from '../lib/displayContact';
import {
  MONTHLY_CANDIDATURE_ALERTS_STORAGE_KEY,
  countUnseenMonthlyCandidatureAlerts,
  parseMonthlyCandidatureAlertsSeen,
} from '../utils/monthlyCandidatureAlerts';
import { runAfterInteractions } from '../utils/runAfterInteractions';
import { TAB_BAR_SPACE_STYLE } from '../navigation/floatingTabBar';
import { onTabScroll } from '../navigation/tabBarScroll';
import { fetchHasCohostAccess } from '../hooks/useCohosts';

/**
 * Derniers espaces connus (hôte, véhicules, bail, hôtels…) par compte : la zone s'affiche
 * tout de suite à l'ouverture du profil, puis se revérifie en arrière-plan. Gardés aussi sur
 * le téléphone pour le prochain lancement. Jamais repris pour un autre compte.
 */
type KnownSpaces = {
  pending: boolean;
  cohost: boolean;
  vehicles: boolean;
  monthly: boolean;
  hotels: boolean;
  candidatureAlerts: number;
};
const SPACES_STORAGE_PREFIX = 'profile_spaces_v1:';
const knownSpaces = new Map<string, KnownSpaces>();

const ProfileScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { user, loading: authLoading, signOut } = useAuth();
  
  // Détecter si on est dans le TabNavigator (ProfileTab) ou dans le Stack (Profile)
  const isInTabNavigator = route.name === 'ProfileTab' || route.name === 'HostProfileTab' || route.name === 'VehicleOwnerProfileTab' || route.name === 'VehicleProfileTab' || route.name === 'MonthlyRentalProfileTab' || route.name === 'HotelProfileTab';
  const { t, language, setLanguage } = useLanguage();
  const { monthlyRental, hotel: hotelEnabled, loading: flagsLoading } = useFeatureFlags();
  const { profile, loading, error, refreshProfile } = useUserProfile();
  const { isStaff } = useOnboardingStaff();
  const { verificationStatus, isVerified, statusReady: identityReady } = useIdentityVerification();
  const { isEmailVerified, emailStatusKnown, emailStatusReady, generateVerificationCode, checkEmailVerificationStatus } = useEmailVerification();
  const { getApplications } = useHostApplications();
  const { getMyVehicles } = useVehicles();
  const [showEmailVerification, setShowEmailVerification] = useState(false);
  const initialSpaces = user?.id ? knownSpaces.get(user.id) : undefined;
  const [hasPendingApplications, setHasPendingApplications] = useState(initialSpaces?.pending ?? false);
  const [hasCohostAccess, setHasCohostAccess] = useState(initialSpaces?.cohost ?? false);
  const [hasVehicles, setHasVehicles] = useState(initialSpaces?.vehicles ?? false);
  const [hasMonthlyListings, setHasMonthlyListings] = useState(initialSpaces?.monthly ?? false);
  const [hasHotels, setHasHotels] = useState(initialSpaces?.hotels ?? false);
  const [monthlyCandidatureAlertCount, setMonthlyCandidatureAlertCount] = useState(initialSpaces?.candidatureAlerts ?? 0);
  /** Évite d’afficher les boutons Espace… à vide puis de les faire apparaître après coup. */
  const [spacesReady, setSpacesReady] = useState(() => !!(user?.id && knownSpaces.has(user.id)));
  const contentOpacity = useRef(new Animated.Value(1)).current;
  const isLoggingOutRef = useRef(false);
  const sessionKey = user?.id ?? 'guest';
  const prevSessionKey = useRef(sessionKey);

  useEffect(() => {
    if (authLoading) return;
    if (prevSessionKey.current === sessionKey) return;
    prevSessionKey.current = sessionKey;
    contentOpacity.setValue(0.92);
    Animated.timing(contentOpacity, {
      toValue: 1,
      duration: 360,
      useNativeDriver: true,
    }).start();
  }, [sessionKey, authLoading, contentOpacity]);

  /** Après déconnexion : retour Explorer (pas l’écran « Mode invité » du profil). */
  const goToExplorerAfterLogout = () => {
    navigation.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [
          {
            name: 'Home',
            state: {
              index: 0,
              routes: [
                { name: 'HomeTab' },
                { name: 'MessagingTab' },
                { name: 'BookingsTab' },
                { name: 'FavoritesTab' },
                { name: 'ProfileTab' },
              ],
            },
          },
        ],
      }),
    );
  };

  const loadSpaceExtras = React.useCallback(async () => {
    if (!user) {
      setHasPendingApplications(false);
      setHasCohostAccess(false);
      setHasVehicles(false);
      setHasMonthlyListings(false);
      setHasHotels(false);
      setMonthlyCandidatureAlertCount(0);
      setSpacesReady(true);
      return;
    }
    try {
      // Résoudre tout avant de setState → lignes Espace affichées ensemble (pas de pop progressif)
      const [pending, vehicles, monthly, hotels, candidatureAlerts, cohost] = await Promise.all([

        (async () => {
          try {
            const applications = await getApplications();
            return applications.some(
              (app) => app.status === 'pending' || app.status === 'reviewing',
            );
          } catch {
            return false;
          }
        })(),
        (async () => {
          try {
            const list = await getMyVehicles();
            return list.length > 0;
          } catch {
            return false;
          }
        })(),
        (async () => {
          try {
            const { data, error } = await supabase
              .from('monthly_rental_listings')
              .select('id')
              .eq('owner_id', user.id)
              .limit(1);
            return !error && !!data && data.length > 0;
          } catch {
            return false;
          }
        })(),
        (async () => {
          try {
            const { data, error } = await supabase
              .from('hotel_establishments')
              .select('id')
              .eq('host_id', user.id)
              .limit(1);
            return !error && !!data && data.length > 0;
          } catch {
            return false;
          }
        })(),
        (async () => {
          try {
            const { data, error } = await supabase
              .from('monthly_rental_candidatures')
              .select('id, status, updated_at, decided_at, docs_requested_at')
              .eq('tenant_id', user.id)
              .in('status', ['accepted', 'rejected', 'docs_requested']);
            if (error || !data) return 0;
            const raw = await AsyncStorage.getItem(MONTHLY_CANDIDATURE_ALERTS_STORAGE_KEY);
            const seen = parseMonthlyCandidatureAlertsSeen(raw);
            return countUnseenMonthlyCandidatureAlerts(data, seen);
          } catch {
            return 0;
          }
        })(),
        fetchHasCohostAccess(),
      ]);
      setHasPendingApplications(pending);
      setHasCohostAccess(cohost);
      setHasVehicles(vehicles);
      setHasMonthlyListings(monthly);
      setHasHotels(hotels);
      setMonthlyCandidatureAlertCount(candidatureAlerts);
      const snapshot: KnownSpaces = { pending, cohost, vehicles, monthly, hotels, candidatureAlerts };
      knownSpaces.set(user.id, snapshot);
      AsyncStorage.setItem(SPACES_STORAGE_PREFIX + user.id, JSON.stringify(snapshot)).catch(() => {});
    } finally {
      setSpacesReady(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getApplications non mémoïsé
  }, [user]);

  // Reset au changement d’utilisateur (sinon anciennes lignes visibles un instant)
  useEffect(() => {
    const uid = user?.id;
    const applySpaces = (k: KnownSpaces) => {
      setHasPendingApplications(k.pending);
      setHasCohostAccess(k.cohost);
      setHasVehicles(k.vehicles);
      setHasMonthlyListings(k.monthly);
      setHasHotels(k.hotels);
      setMonthlyCandidatureAlertCount(k.candidatureAlerts);
      setSpacesReady(true);
    };
    const mem = uid ? knownSpaces.get(uid) : undefined;
    if (mem) {
      applySpaces(mem);
    } else {
      setSpacesReady(false);
      if (uid) {
        // Lancement de l'app : reprendre les espaces gardés sur le téléphone (bien plus rapide
        // que les requêtes), sauf si la vérification en ligne a déjà répondu.
        AsyncStorage.getItem(SPACES_STORAGE_PREFIX + uid)
          .then((raw) => {
            if (!raw || knownSpaces.has(uid)) return;
            const k = JSON.parse(raw) as KnownSpaces;
            knownSpaces.set(uid, k);
            applySpaces(k);
          })
          .catch(() => {});
      }
    }
    if (!user) {
      setHasPendingApplications(false);
      setHasVehicles(false);
      setHasMonthlyListings(false);
      setHasHotels(false);
      setMonthlyCandidatureAlertCount(0);
      setSpacesReady(true);
    }
  }, [user?.id]);

  // Rafraîchir le profil quand l'écran devient actif (seulement si connecté)
  useFocusEffect(
    React.useCallback(() => {
      if (!user) return;
      const task = runAfterInteractions(() => {
        refreshProfile();
        void loadSpaceExtras();
        checkEmailVerificationStatus(true);
      });
      return () => task.cancel();
    }, [user, loadSpaceExtras, refreshProfile, checkEmailVerificationStatus]),
  );


  const handleEmailVerification = async () => {
    if (!profile) return;
    
    const email = user?.email;
    if (!email) {
      Alert.alert(t('common.error'), t('auth.emailNotFound'));
      return;
    }
    
    console.log('📧 Début de la vérification d\'email pour:', email);
    
    const result = await generateVerificationCode(email, profile.first_name || '');
    
    if (result.success) {
      console.log('✅ Code généré avec succès, affichage de la modal');
      Alert.alert(
        t('emailVerification.codeSent'),
        t('emailVerification.codeSentDesc'),
        [{ text: t('common.ok'), onPress: () => setShowEmailVerification(true) }]
      );
    } else {
      console.error('❌ Erreur lors de la génération du code:', result.error);
      const errorMessage = result.error || 'Impossible d\'envoyer le code de vérification';
      Alert.alert(
        t('common.error'),
        errorMessage + '\n\n' + t('common.checkConnection'),
        [{ text: t('common.ok') }]
      );
    }
  };

  const handleEmailVerificationSuccess = async () => {
    setShowEmailVerification(false);
    
    // Attendre un peu pour que la base de données soit mise à jour
    await new Promise(resolve => setTimeout(resolve, 800));
    
    // Forcer le rafraîchissement du statut de vérification de l'email immédiatement
    await checkEmailVerificationStatus(true); // force = true
    
    // Rafraîchir le profil pour mettre à jour toutes les informations
    await refreshProfile();
    
    // Vérifier à nouveau après un délai pour être sûr que la DB est bien à jour
    setTimeout(async () => {
      await checkEmailVerificationStatus(true);
      await refreshProfile();
    }, 1500);
    
    // Dernière vérification après un délai supplémentaire pour être absolument sûr
    setTimeout(async () => {
      await checkEmailVerificationStatus(true);
    }, 3000);
  };

  const handleCloseEmailVerification = () => {
    setShowEmailVerification(false);
  };

  const handleLogout = () => {
    Alert.alert(
      t('profile.logout'),
      t('profile.logoutConfirm'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('profile.logout'),
          style: 'destructive',
          onPress: async () => {
            try {
              isLoggingOutRef.current = true;
              await AsyncStorage.removeItem('preferredMode');
              clearProfileCache();
              goToExplorerAfterLogout();
              await signOut();
            } catch (error: any) {
              console.error('Erreur lors de la déconnexion:', error);
              
              if (error?.message?.includes('Auth session missing')) {
                clearProfileCache();
                goToExplorerAfterLogout();
                return;
              }
              
              isLoggingOutRef.current = false;
              Alert.alert(t('common.error'), t('profile.logoutError'));
            }
          },
        },
      ]
    );
  };

  // Mode courant (Mon compte ISO : mêmes switchers dans tous les espaces)
  const isInHostMode = route.name === 'HostProfileTab';
  const isInVehicleMode =
    route.name === 'VehicleOwnerProfileTab' || route.name === 'VehicleProfileTab';
  const isInMonthlyRentalMode = route.name === 'MonthlyRentalProfileTab';
  const isInHotelMode = route.name === 'HotelProfileTab';
  const isInTravelerMode =
    !isInHostMode && !isInVehicleMode && !isInMonthlyRentalMode && !isInHotelMode;
  const accountFromMode = isInHostMode
    ? 'host'
    : isInVehicleMode
      ? 'vehicle'
      : isInMonthlyRentalMode
        ? 'monthly_rental'
        : isInHotelMode
          ? 'hotel'
          : 'traveler';

  // Créer les éléments de menu de base
  // Note: "Mes réservations" n'est plus ici car accessible via l'onglet "Réservations" de la navigation principale
  const baseMenuItems = [
    {
      id: 'edit',
      title: t('profile.edit'),
      icon: 'person-outline',
      onPress: () => navigation.navigate('EditProfile'),
    },
    {
      id: 'addListing',
      title: t('account.addListing'),
      icon: 'add-circle-outline',
      onPress: () => navigation.navigate('AddListingChoice' as never),
    },
    {
      id: 'myGuestReviews',
      title: t('profile.myReviews'),
      icon: 'star-outline',
      onPress: () => navigation.navigate('MyGuestReviews' as never),
    },
    {
      id: 'referral',
      title: t('profile.referral'),
      icon: 'gift-outline',
      onPress: () => navigation.navigate('GuestReferral' as never),
    },
  ];

  // Élément pour l'espace hôte (navigation complète avec onglets)
  const hostSpaceItem = {
    id: 'hostSpace',
    title: t('profile.hostSpace'),
    icon: 'business-outline',
    onPress: async () => {
      Alert.alert(
        t('profile.switchToHost'),
        t('profile.switchToHostConfirmDesc'),
        [
          {
            text: t('common.cancel'),
            style: 'cancel',
          },
          {
            text: t('common.continue'),
            onPress: async () => {
              navigation.navigate('ModeTransition' as never, {
                targetMode: 'host',
                targetPath: 'HostSpace',
                fromMode: accountFromMode,
              });
            },
            style: 'default',
          },
        ]
      );
    },
  };

  // Élément pour l'espace véhicules (navigation complète avec onglets)
  const vehicleSpaceItem = {
    id: 'vehicleSpace',
    title: t('account.vehicleSpace'),
    icon: 'car-outline',
    onPress: async () => {
      Alert.alert(
        t('account.vehicleSpace'),
        t('profile.switchToVehicleConfirmDesc'),
        [
          {
            text: t('common.cancel'),
            style: 'cancel',
          },
          {
            text: t('common.continue'),
            onPress: async () => {
              navigation.navigate('ModeTransition' as never, {
                targetMode: 'vehicle',
                targetPath: 'VehicleOwnerSpace',
                fromMode: accountFromMode,
              });
            },
            style: 'default',
          },
        ]
      );
    },
  };

  // Éléments de menu communs
  const commonMenuItems = [
    {
      id: 'helpAssistant',
      title: t('settings.helpAssistant'),
      icon: 'chatbubble-ellipses-outline',
      onPress: () => navigation.navigate('HelpAssistant' as never),
    },
    {
      id: 'conciergerie',
      title: t('header.concierge'),
      icon: 'sparkles-outline',
      onPress: () => navigation.navigate('Conciergerie' as never),
    },
    {
      id: 'settings',
      title: t('settings.title'),
      icon: 'settings-outline',
      onPress: () => navigation.navigate('Settings' as never),
    },
  ];

  // Construire la liste des éléments de menu selon le profil
  let menuItems = [...baseMenuItems];

  /** Flags + checks espaces prêts → pas de lignes qui « pop » après coup */
  const spacesUiReady = spacesReady && !flagsLoading;

  if (spacesUiReady && monthlyRental && !isInMonthlyRentalMode) {
    menuItems.splice(3, 0, {
      id: 'myMonthlyCandidatures',
      title: t('account.monthlyApplications'),
      icon: 'document-text-outline',
      onPress: () => navigation.navigate('MyMonthlyRentalCandidatures' as never),
      showAlert: monthlyCandidatureAlertCount > 0,
    } as any);
  }

  // Ajouter l'élément hôte si l'utilisateur est hôte OU a des candidatures en cours
  if (spacesUiReady && (profile?.is_host || hasPendingApplications || hasCohostAccess) && !isInHostMode) {
    menuItems.push(hostSpaceItem);
  }

  // Ajouter "Espace Véhicules" si l'utilisateur a des véhicules (navigation complète)
  if (spacesUiReady && hasVehicles && !isInVehicleMode) {
    menuItems.push(vehicleSpaceItem);
  }

  // Ajouter "Mode bail longue durée" si l'utilisateur a au moins un bail longue durée (et qu'on n'est pas déjà dans ce mode)
  if (spacesUiReady && monthlyRental && hasMonthlyListings && !isInMonthlyRentalMode) {
    menuItems.push({
      id: 'monthlyRentalSpace',
      title: t('account.monthlySpace'),
      icon: 'business-outline',
      onPress: () => {
        Alert.alert(
          t('account.monthlySpace'),
          t('profile.switchToMonthlyConfirmDesc'),
          [
            { text: t('common.cancel'), style: 'cancel' },
            {
              text: t('common.continue'),
              onPress: () => {
                navigation.navigate('ModeTransition' as never, {
                  targetMode: 'monthly_rental',
                  targetPath: 'MonthlyRentalOwnerSpace',
                  fromMode: accountFromMode,
                });
              },
            },
          ]
        );
      },
    });
  }

  // Mode hôtel si l’utilisateur a un établissement
  if (spacesUiReady && hotelEnabled && hasHotels && !isInHotelMode) {
    menuItems.push({
      id: 'hotelSpace',
      title: t('account.hotelSpace'),
      icon: 'business-outline',
      onPress: () => {
        Alert.alert(t('account.hotelSpace'), t('profile.switchToHotelConfirmDesc'), [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.continue'),
            onPress: () => {
              navigation.navigate('ModeTransition' as never, {
                targetMode: 'hotel',
                targetPath: 'HotelOwnerSpace',
                fromMode: accountFromMode,
              });
            },
          },
        ]);
      },
    });
  }

  // Espace voyageur depuis n’importe quel autre espace
  if (spacesUiReady && !isInTravelerMode) {
    menuItems.push({
      id: 'travelerSpace',
      title: t('account.travelerSpace'),
      icon: 'airplane-outline',
      onPress: () => {
        Alert.alert(t('account.travelerSpace'), t('profile.switchToTravelerConfirmDesc'), [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.continue'),
            onPress: () => {
              navigation.navigate('ModeTransition' as never, {
                targetMode: 'traveler',
                targetPath: 'Home',
                fromMode: accountFromMode,
              });
            },
          },
        ]);
      },
    });
  }

  // Remboursements & Pénalités : espaces propriétaire (pas en espace voyageur)
  const isOwnerSpace =
    isInHostMode || isInVehicleMode || isInMonthlyRentalMode || isInHotelMode;
  if (isOwnerSpace && (profile?.is_host || hasVehicles || hasMonthlyListings || hasHotels)) {
    menuItems.push({
      id: 'penalties',
      title: t('account.penalties'),
      icon: 'alert-circle-outline',
      onPress: () => navigation.navigate('Penalties' as never),
    });
  }

  // Déclarer un litige : onglet voyageur (visible pour tous, envoi des infos à accueil@akwahome.com)
  menuItems.push({
    id: 'declareDispute',
    title: t('account.declareDispute'),
    icon: 'document-text-outline',
    onPress: () => navigation.navigate('DeclareDispute' as never),
  });

  // Ajouter les éléments communs
  menuItems = [...menuItems, ...commonMenuItems];

  if (isStaff) {
    menuItems.push({
      id: 'admin',
      title: t('account.admin'),
      icon: 'shield-outline',
      onPress: () => navigation.navigate('Admin'),
    });
  }

  // Utiliser la liste construite dynamiquement
  const finalMenuItems = menuItems;

  const goToAuthScreen = (mode: 'login' | 'signup') => {
    navigation.navigate('Auth' as never, { mode } as never);
  };

  if (authLoading) {
    return <ProfileLoadingSkeleton />;
  }

  // Invité ou session expirée : pas de « redirection » automatique (souvent bloquée depuis l’onglet) — écran explicite + reset stack
  const sessionExpired =
    !!error &&
    (error.includes('Session expirée') || error.includes('Auth session missing'));

  if (!user || sessionExpired) {
    if (isLoggingOutRef.current) {
      return <ProfileLoadingSkeleton />;
    }
    return (
      <Animated.View style={{ flex: 1, opacity: contentOpacity }}>
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <View style={[styles.centerContainer, styles.guestContent]}>
          <Ionicons name="person-circle-outline" size={48} color="#94a3b8" />
          <Text style={styles.guestTitle}>{t('guest.accountTitle')}</Text>
          <Text style={styles.guestSubtitle}>
            {sessionExpired
              ? t('profile.sessionExpiredGuest')
              : t('profile.guestSubtitle')}
          </Text>
          <TouchableOpacity style={styles.guestPrimaryButton} onPress={() => goToAuthScreen('login')} accessibilityRole="button">
            <Text style={styles.guestPrimaryButtonText}>{t('guest.cta')}</Text>
          </TouchableOpacity>
        </View>
        {!isInTabNavigator && <BottomNavigationBar activeScreen="compte" />}
      </SafeAreaView>
      </Animated.View>
    );
  }

  // Première ouverture : attendre les statuts pour tout afficher d'un coup. Ensuite, ils sont déjà connus.
  if ((loading && !profile) || !emailStatusReady || !identityReady) {
    return <ProfileLoadingSkeleton />;
  }

  return (
    <Animated.View style={{ flex: 1, opacity: contentOpacity }}>
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScrollView 
        contentContainerStyle={[[styles.scrollContainer, { paddingBottom: 80 }], TAB_BAR_SPACE_STYLE]}
        onScroll={onTabScroll}
        scrollEventThrottle={16}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.avatarContainer}>
            {/* Initiales tout de suite ; la photo (réduite, en cache) se pose dessus dès qu'elle arrive. */}
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarInitials}>
                {((profile?.first_name || '').charAt(0) + (profile?.last_name || '').charAt(0)).toUpperCase() || 'A'}
              </Text>
              {profile?.avatar_url ? (
                <ExpoImage
                  source={{
                    uri: getOptimizedSupabaseImageUrl(profile.avatar_url, { width: 240, height: 240, quality: 80 }),
                  }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={120}
                  recyclingKey={profile.avatar_url}
                />
              ) : null}
            </View>
            {/* Badge de vérification d'identité */}
            {verificationStatus === 'verified' && (
              <View style={styles.verifiedBadge}>
                <Ionicons name="checkmark-circle" size={20} color="#10b981" />
              </View>
            )}
          </View>
          <Text style={styles.userName}>
            {profile?.first_name || t('profile.userFallback')} {profile?.last_name || ''}
          </Text>
          {(() => {
            const phoneAccount = isPhonePseudoEmail(user?.email);
            const phoneDisplay = displayEmailOrPhone(
              user?.email,
              (profile as { phone?: string } | null)?.phone,
            );
            const contactEmail = phoneAccount
              ? getProfileContactEmail(user?.email, profile?.email)
              : profile?.email || user?.email || '';
            const showEmailStatus = !phoneAccount || !!contactEmail;

            if (!phoneDisplay && !contactEmail) return null;

            return (
              <>
                {phoneAccount && phoneDisplay ? (
                  <Text style={styles.userEmail}>{phoneDisplay}</Text>
                ) : null}
                {contactEmail ? (
                  <Text style={[styles.userEmail, phoneAccount && phoneDisplay && styles.userEmailSecondary]}>
                    {contactEmail}
                  </Text>
                ) : !phoneAccount && phoneDisplay ? (
                  <Text style={styles.userEmail}>{phoneDisplay}</Text>
                ) : null}
                {showEmailStatus && contactEmail && emailStatusKnown && (
                  <View style={styles.emailStatusContainer}>
                    <Ionicons
                      name={isEmailVerified ? 'checkmark-circle' : 'alert-circle'}
                      size={16}
                      color={isEmailVerified ? '#10b981' : '#f59e0b'}
                    />
                    <Text style={styles.emailStatusText}>
                      {isEmailVerified ? t('auth.emailVerified') : t('auth.emailNotVerified')}
                    </Text>
                    {!isEmailVerified && (
                      <TouchableOpacity
                        style={styles.verifyEmailButton}
                        onPress={handleEmailVerification}
                      >
                        <Text style={styles.verifyEmailButtonText}>{t('auth.verifyEmail')}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </>
            );
          })()}
          
          {/* Statut de vérification d'identité */}
          {verificationStatus && (
            <View style={styles.identityStatusContainer}>
              <Ionicons 
                name={
                  verificationStatus === 'verified' ? 'checkmark-circle' :
                  verificationStatus === 'pending' ? 'time' :
                  verificationStatus === 'rejected' ? 'close-circle' : 'alert-circle'
                } 
                size={16} 
                color={
                  verificationStatus === 'verified' ? '#10b981' :
                  verificationStatus === 'pending' ? '#f59e0b' :
                  verificationStatus === 'rejected' ? '#ef4444' : '#6b7280'
                } 
              />
              <Text style={[
                styles.identityStatusText,
                {
                  color: verificationStatus === 'verified' ? '#10b981' :
                         verificationStatus === 'pending' ? '#f59e0b' :
                         verificationStatus === 'rejected' ? '#ef4444' : '#6b7280'
                }
              ]}>
                {verificationStatus === 'verified' ? t('profile.identityVerified') :
                 verificationStatus === 'pending' ? t('profile.identityPending') :
                 verificationStatus === 'rejected' ? t('profile.identityRejected') : t('profile.identityUnverified')}
              </Text>
            </View>
          )}
        </View>

        {/* Vérification d'identité */}
        <View style={styles.identitySection}>
          <IdentityVerificationAlert />
        </View>

        {/* Espaces : afficher d’un coup (flags + checks) pour éviter les lignes qui apparaissent en retard */}
        {!spacesUiReady ? (
          // Toute première ouverture (rien de gardé) : un emplacement discret, pas de roue.
          <View style={styles.spacesLoadingContainer}>
            <View style={styles.spacePlaceholder} />
          </View>
        ) : (
          <>
            {(profile?.is_host || hasPendingApplications || hasCohostAccess) && !isInHostMode && (
              <View style={styles.hostSpaceContainer}>
                <TouchableOpacity
                  style={styles.hostSpaceButton}
                  onPress={hostSpaceItem.onPress}
                  activeOpacity={0.8}
                >
                  <View style={styles.hostSpaceContent}>
                    <View style={styles.hostSpaceIconContainer}>
                      <Ionicons name="business" size={18} color="#fff" />
                    </View>
                    <View style={styles.hostSpaceTextContainer}>
                      <Text style={styles.hostSpaceText}>{t('profile.hostSpace')}</Text>
                      <Text style={styles.hostSpaceSubtext}>{t('profile.hostSpaceDesc')}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#fff" />
                  </View>
                </TouchableOpacity>
              </View>
            )}

            {hasVehicles && !isInVehicleMode && (
              <View style={styles.vehicleSpaceContainer}>
                <TouchableOpacity
                  style={styles.vehicleSpaceButton}
                  onPress={vehicleSpaceItem.onPress}
                  activeOpacity={0.8}
                >
                  <View style={styles.vehicleSpaceContent}>
                    <View style={styles.vehicleSpaceIconContainer}>
                      <Ionicons name="car" size={18} color="#fff" />
                    </View>
                    <View style={styles.vehicleSpaceTextContainer}>
                      <Text style={styles.vehicleSpaceText}>{t('account.vehicleSpace')}</Text>
                      <Text style={styles.vehicleSpaceSubtext}>{t('account.vehicleSubtitle')}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#fff" />
                  </View>
                </TouchableOpacity>
              </View>
            )}

            {monthlyRental && hasMonthlyListings && !isInMonthlyRentalMode && (
              <View style={styles.monthlyRentalSpaceContainer}>
                <TouchableOpacity
                  style={styles.monthlyRentalSpaceButton}
                  onPress={() => {
                    Alert.alert(
                      t('account.monthlySpace'),
                      t('profile.switchToMonthlyConfirmDesc'),
                      [
                        { text: t('common.cancel'), style: 'cancel' },
                        {
                          text: t('common.continue'),
                          onPress: () => {
                            navigation.navigate('ModeTransition' as never, {
                              targetMode: 'monthly_rental',
                              targetPath: 'MonthlyRentalOwnerSpace',
                              fromMode: accountFromMode,
                            });
                          },
                        },
                      ]
                    );
                  }}
                  activeOpacity={0.8}
                >
                  <View style={styles.monthlyRentalSpaceContent}>
                    <View style={styles.monthlyRentalSpaceIconContainer}>
                      <Ionicons name="business" size={18} color="#fff" />
                    </View>
                    <View style={styles.monthlyRentalSpaceTextContainer}>
                      <Text style={styles.monthlyRentalSpaceText}>{t('account.monthlySpace')}</Text>
                      <Text style={styles.monthlyRentalSpaceSubtext}>
                        {t('account.monthlySubtitle')}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#fff" />
                  </View>
                </TouchableOpacity>
              </View>
            )}

            {hotelEnabled && hasHotels && !isInHotelMode && (
              <View style={styles.hotelSpaceContainer}>
                <TouchableOpacity
                  style={styles.hotelSpaceButton}
                  onPress={() => {
                    Alert.alert(t('account.hotelSpace'), t('profile.switchToHotelConfirmDesc'), [
                      { text: t('common.cancel'), style: 'cancel' },
                      {
                        text: t('common.continue'),
                        onPress: () => {
                          navigation.navigate('ModeTransition' as never, {
                            targetMode: 'hotel',
                            targetPath: 'HotelOwnerSpace',
                            fromMode: accountFromMode,
                          });
                        },
                      },
                    ]);
                  }}
                  activeOpacity={0.8}
                >
                  <View style={styles.hotelSpaceContent}>
                    <View style={styles.hotelSpaceIconContainer}>
                      <Ionicons name="business" size={18} color="#fff" />
                    </View>
                    <View style={styles.hotelSpaceTextContainer}>
                      <Text style={styles.hotelSpaceText}>{t('account.hotelSpace')}</Text>
                      <Text style={styles.hotelSpaceSubtext}>{t('account.hotelSubtitle')}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#fff" />
                  </View>
                </TouchableOpacity>
              </View>
            )}

            {!isInTravelerMode && (
              <View style={styles.travelerSpaceContainer}>
                <TouchableOpacity
                  style={styles.travelerSpaceButton}
                  onPress={() => {
                    Alert.alert(t('account.travelerSpace'), t('profile.switchToTravelerConfirmDesc'), [
                      { text: t('common.cancel'), style: 'cancel' },
                      {
                        text: t('common.continue'),
                        onPress: () => {
                          navigation.navigate('ModeTransition' as never, {
                            targetMode: 'traveler',
                            targetPath: 'Home',
                            fromMode: accountFromMode,
                          });
                        },
                      },
                    ]);
                  }}
                  activeOpacity={0.8}
                >
                  <View style={styles.travelerSpaceContent}>
                    <View style={styles.travelerSpaceIconContainer}>
                      <Ionicons name="airplane" size={18} color="#fff" />
                    </View>
                    <View style={styles.travelerSpaceTextContainer}>
                      <Text style={styles.travelerSpaceText}>{t('account.travelerSpace')}</Text>
                      <Text style={styles.travelerSpaceSubtext}>{t('account.travelerSubtitle')}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#fff" />
                  </View>
                </TouchableOpacity>
              </View>
            )}
          </>
        )}

        {/* Menu Items */}
        <View style={styles.menuContainer}>
          <View style={styles.languageRow}>
            <View style={styles.languageRowLeft}>
              <Ionicons name="language-outline" size={24} color="#333" />
              <Text style={[styles.menuItemText, { marginLeft: 12 }]}>{t('settings.language')}</Text>
            </View>
            <View style={styles.languageToggle}>
              <TouchableOpacity
                style={[styles.languageChip, language === 'fr' && styles.languageChipActive]}
                onPress={() => void setLanguage('fr')}
                activeOpacity={0.85}
              >
                <Text style={[styles.languageChipText, language === 'fr' && styles.languageChipTextActive]}>
                  FR
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.languageChip, language === 'en' && styles.languageChipActive]}
                onPress={() => void setLanguage('en')}
                activeOpacity={0.85}
              >
                <Text style={[styles.languageChipText, language === 'en' && styles.languageChipTextActive]}>
                  EN
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          {menuItems
            .filter(
              (item) =>
                item.id !== 'hostSpace' &&
                item.id !== 'vehicleSpace' &&
                item.id !== 'monthlyRentalSpace' &&
                item.id !== 'hotelSpace' &&
                item.id !== 'travelerSpace',
            )
            .map((item) => (
              <TouchableOpacity
                key={item.id}
                style={styles.menuItem}
                onPress={item.onPress}
              >
                <View style={styles.menuItemLeft}>
                  <Ionicons name={item.icon as any} size={24} color="#333" />
                  <Text style={styles.menuItemText}>{item.title}</Text>
                  {(item as { showAlert?: boolean }).showAlert ? (
                    <View style={styles.menuAlertDot} />
                  ) : null}
                </View>
                <Ionicons name="chevron-forward" size={20} color="#ccc" />
              </TouchableOpacity>
            ))}
        </View>

        {/* Logout Button */}
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={24} color="#e74c3c" />
          <Text style={styles.logoutText}>{t('profile.logout')}</Text>
        </TouchableOpacity>

        {/* App Info */}
        <View style={styles.appInfo}>
          <Text style={styles.appVersion}>AkwaHome v{APP_VERSION}</Text>
          <Text style={styles.appDescription}>
            {t('profile.appDescription')}
          </Text>
        </View>
      </ScrollView>
      
      {/* Modal de vérification d'email */}
      {user && profile && (
        <EmailVerificationModal
          visible={showEmailVerification}
          email={user.email || ''}
          firstName={profile.first_name || ''}
          onVerificationSuccess={handleEmailVerificationSuccess}
          onClose={handleCloseEmailVerification}
        />
      )}
      
      {/* Menu de navigation en bas - seulement si on est dans le Stack, pas dans le TabNavigator */}
      {!isInTabNavigator && <BottomNavigationBar activeScreen="compte" />}
    </SafeAreaView>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 16,
    color: '#666',
  },
  guestContent: {
    paddingHorizontal: 28,
    justifyContent: 'center',
  },
  guestTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 16,
    textAlign: 'center',
  },
  guestSubtitle: {
    fontSize: 15,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 22,
    maxWidth: 300,
  },
  guestPrimaryButton: {
    marginTop: 24,
    backgroundColor: '#2E7D32',
    height: 52,
    paddingHorizontal: 28,
    borderRadius: 14,
    minWidth: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestPrimaryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  guestSecondaryButton: {
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  guestSecondaryButtonText: {
    color: TRAVELER_COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  scrollContainer: {
    flexGrow: 1,
  },
  header: {
    backgroundColor: '#fff',
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: 15,
  },
  avatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 3,
    borderColor: '#2E7D32',
  },
  avatarFallback: {
    overflow: 'hidden',
    backgroundColor: '#e8f2ea',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: { fontSize: 32, fontWeight: '700', color: '#2E7D32' },
  userName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 5,
  },
  userEmail: {
    fontSize: 16,
    color: '#666',
  },
  userEmailSecondary: {
    marginTop: 4,
  },
  verifiedBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#fff',
    borderRadius: 15,
    padding: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  identityStatusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#f8f9fa',
    borderRadius: 20,
    alignSelf: 'center',
  },
  identityStatusText: {
    fontSize: 14,
    fontWeight: '500',
    marginLeft: 6,
  },
  emailStatusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    paddingHorizontal: 20,
  },
  emailStatusText: {
    fontSize: 14,
    color: '#666',
    marginLeft: 6,
  },
  verifyEmailButton: {
    backgroundColor: '#2E7D32',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    marginLeft: 10,
  },
  verifyEmailButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
  },
  identitySection: {
    marginHorizontal: 20,
    marginTop: 20,
  },
  spacesLoadingContainer: {
    marginHorizontal: 20,
    marginTop: 20,
    marginBottom: 10,
  },
  spacePlaceholder: {
    height: 64,
    borderRadius: 12,
    backgroundColor: '#eef1f4',
  },
  menuContainer: {
    backgroundColor: '#fff',
    marginTop: 20,
    marginHorizontal: 20,
    borderRadius: 12,
    overflow: 'hidden',
  },
  languageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
  },
  languageRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  languageToggle: {
    flexDirection: 'row',
    backgroundColor: '#f3f4f6',
    borderRadius: 20,
    padding: 3,
  },
  languageChip: {
    minWidth: 44,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 17,
    alignItems: 'center',
  },
  languageChipActive: {
    backgroundColor: '#e67e22',
  },
  languageChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#666',
  },
  languageChipTextActive: {
    color: '#fff',
  },
  hostSpaceContainer: {
    marginHorizontal: 20,
    marginTop: 20,
    marginBottom: 10,
  },
  hostSpaceButton: {
    backgroundColor: '#16a34a', // Vert pour mode hôte (comme sur le site web)
    borderRadius: 12,
    padding: 16,
    shadowColor: '#16a34a',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  hostSpaceContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hostSpaceIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  hostSpaceTextContainer: {
    flex: 1,
  },
  hostSpaceText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 2,
  },
  hostSpaceSubtext: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  vehicleSpaceContainer: {
    marginHorizontal: 20,
    marginTop: 10,
    marginBottom: 10,
  },
  vehicleSpaceButton: {
    backgroundColor: '#2563eb', // Bleu pour mode véhicule (comme sur le site web)
    borderRadius: 12,
    padding: 16,
    shadowColor: '#2563eb',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  vehicleSpaceContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  vehicleSpaceIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  vehicleSpaceTextContainer: {
    flex: 1,
  },
  vehicleSpaceText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 2,
  },
  vehicleSpaceSubtext: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  monthlyRentalSpaceContainer: {
    marginHorizontal: 20,
    marginTop: 10,
    marginBottom: 10,
  },
  hotelSpaceContainer: {
    marginHorizontal: 20,
    marginTop: 10,
    marginBottom: 10,
  },
  hotelSpaceButton: {
    backgroundColor: HOTEL_COLORS.primary,
    borderRadius: 12,
    overflow: 'hidden',
  },
  hotelSpaceContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    gap: 12,
  },
  hotelSpaceIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hotelSpaceTextContainer: {
    flex: 1,
  },
  hotelSpaceText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  hotelSpaceSubtext: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    marginTop: 2,
  },
  monthlyRentalSpaceButton: {
    backgroundColor: MONTHLY_RENTAL_COLORS.primary,
    borderRadius: 12,
    padding: 16,
    shadowColor: MONTHLY_RENTAL_COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  monthlyRentalSpaceContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthlyRentalSpaceIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  monthlyRentalSpaceTextContainer: {
    flex: 1,
  },
  monthlyRentalSpaceText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 2,
  },
  monthlyRentalSpaceSubtext: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  travelerSpaceContainer: {
    marginHorizontal: 20,
    marginTop: 10,
    marginBottom: 10,
  },
  travelerSpaceButton: {
    backgroundColor: TRAVELER_COLORS.primary,
    borderRadius: 12,
    padding: 16,
    shadowColor: TRAVELER_COLORS.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  travelerSpaceContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  travelerSpaceIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  travelerSpaceTextContainer: {
    flex: 1,
  },
  travelerSpaceText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
    marginBottom: 2,
  },
  travelerSpaceSubtext: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  menuItemText: {
    fontSize: 16,
    color: '#333',
    marginLeft: 15,
  },
  menuAlertDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ef4444',
    marginLeft: 8,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    marginHorizontal: 20,
    marginTop: 20,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e74c3c',
  },
  logoutText: {
    fontSize: 16,
    color: '#e74c3c',
    fontWeight: '500',
    marginLeft: 10,
  },
  appInfo: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 20,
  },
  appVersion: {
    fontSize: 14,
    color: '#666',
    marginBottom: 5,
  },
  appDescription: {
    fontSize: 12,
    color: '#999',
    textAlign: 'center',
    lineHeight: 18,
  },
});

export default ProfileScreen;