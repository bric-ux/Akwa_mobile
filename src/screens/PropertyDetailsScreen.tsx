import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { ReportLink } from '../components/ReportModal';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Dimensions,
  ActivityIndicator,
  Modal,
  Linking,
  Animated,
  Easing,
  AccessibilityInfo,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { RouteProp, useRoute, useNavigation } from '@react-navigation/native';
import { useSaveSheet } from '../components/trips/SaveSheet';
import PropertyPlanCars from '../components/PropertyPlanCars';
import SuggestedStays from '../components/SuggestedStays';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { RootStackParamList } from '../types';
import { useProperties } from '../hooks/useProperties';
import { useAuth } from '../services/AuthContext';
import { useFavorites } from '../hooks/useFavorites';
import { useAuthRedirect } from '../hooks/useAuthRedirect';
import { useHostProfile } from '../hooks/useHostProfile';
import { Property } from '../types';
import PropertyImageCarousel from '../components/PropertyImageCarousel';
import PropertyDetailsSkeleton from '../components/PropertyDetailsSkeleton';
import { getPropertySeed, rememberFullProperty } from '../lib/propertySeed';
import BookingModal from '../components/BookingModal';
import ContactHostButton from '../components/ContactHostButton';
import PhotoCategoryDisplay from '../components/PhotoCategoryDisplay';
import PropertyMap from '../components/PropertyMap';
import { supabase } from '../services/supabase';
import { getPriceForDate, getAveragePriceForPeriod } from '../utils/priceCalculator';
import { useLanguage } from '../contexts/LanguageContext';
import { useListingFacts } from '../hooks/useListingFacts';
import ExpandableText from '../components/ExpandableText';
import ListingBrief from '../components/ListingBrief';
import { useCurrency } from '../hooks/useCurrency';
import PropertyReviews from '../components/PropertyReviews';
import { useSearchDatesContext } from '../contexts/SearchDatesContext';
import { getGalleryViewerUrl } from '../utils/media';
import { log, logError } from '../utils/logger';
import { getCancellationPolicyText } from '../utils/cancellationPolicy';
import { getPropertyTypeLabel } from '../utils/propertyTypeLabel';
import { amenityLabel } from '../catalog/amenityCatalog';
import { localizedListingText } from '../utils/localizedListingText';
import { sanitizePublicDescription } from '../utils/sanitizePublicDescription';
import { getPropertyPublicWebUrl, getOwnerPublicWebUrl, shareListingLink } from '../utils/shareListingLink';
import { buildHostProfileInternalParams } from '../utils/profileNavigation';
import { WebView } from 'react-native-webview';
import { normalizeVirtualTourUrl } from '../utils/virtualTourUrl';
import { useNetwork } from '../contexts/NetworkContext';
import { classifyLoadError, type LoadFailureKind } from '../utils/loadError';
import LoadErrorCard from '../components/LoadErrorCard';
import { getPropertyCardLocationLabel } from '../utils/locationLabel';
import { hostReplyPhrase } from '../lib/hostReplyTime';

type PropertyDetailsRouteProp = RouteProp<RootStackParamList, 'PropertyDetails'>;

const PropertyDetailsScreen: React.FC = () => {
  const route = useRoute<PropertyDetailsRouteProp>();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { t, language } = useLanguage();
  const { isOffline } = useNetwork();
  const { formatPrice: formatCurrencyPrice } = useCurrency();
  const {
    propertyId,
    checkIn: routeCheckIn,
    checkOut: routeCheckOut,
    adults: routeAdults,
    children: routeChildren,
    babies: routeBabies,
    openBookingModal,
    planVehicleId: routePlanVehicleId,
    planShares,
    planShareCode,
    trip: tripParam,
  } = route.params;
  /** Le Plan : voiture choisie sur la fiche (ou venant d'une fiche voiture), présélectionnée dans la réservation. */
  const [planVehicleId, setPlanVehicleId] = useState<string | null>(routePlanVehicleId ?? null);
  const { flags: featureFlags } = useFeatureFlags();
  const { getPropertyById } = useProperties();
  const { user } = useAuth();
  const { toggleFavorite, isFavoriteSync, loading: favoriteLoading } = useFavorites();
  const { requireAuthForFavorites } = useAuthRedirect();
  const { hostProfile, getHostProfile, loading: hostProfileLoading } = useHostProfile();
  const { dates: searchDates, setDates: saveSearchDates } = useSearchDatesContext();
  // Ouverture instantanée : l'annonce déjà affichée par la liste (ou déjà ouverte), complétée ensuite.
  const [property, setProperty] = useState<Property | null>(() => getPropertySeed(route.params?.propertyId));
  /** Co-hôtes (prénom + photo uniquement), affichés discrètement sous l'hôte. */
  const [publicCohosts, setPublicCohosts] = useState<{ first_name: string; avatar_url: string | null }[]>([]);
  const cohostsPropertyId = property?.id ?? null;
  useEffect(() => {
    setPublicCohosts([]);
    if (!cohostsPropertyId) return;
    let cancelled = false;
    (supabase as any)
      .rpc('property_public_cohosts', { p_property_id: cohostsPropertyId })
      .then(({ data, error }: { data: { first_name: string; avatar_url: string | null }[] | null; error: unknown }) => {
        if (!cancelled) setPublicCohosts(error ? [] : data || []);
      });
    return () => {
      cancelled = true;
    };
  }, [cohostsPropertyId]);
  const facts = useListingFacts(property as any, language === 'en' ? 'en' : 'fr');
  const [loading, setLoading] = useState(true);
  /** Arrivée de la fiche : fondu et léger glissement vers le haut après la silhouette. */
  const openedWithData = useRef(property != null).current;
  const reveal = useRef(new Animated.Value(openedWithData ? 1 : 0)).current;
  const revealed = useRef(openedWithData);
  /** Fin de l'animation d'ouverture : le bas de la fiche et la réservation se montent ensuite. */
  const [afterOpen, setAfterOpen] = useState(false);
  useEffect(() => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // Une image de plus : laisser l'écran se poser avant de construire le reste.
      requestAnimationFrame(() => setAfterOpen(true));
    };
    const unsub = (navigation as any).addListener?.('transitionEnd', (e: { data?: { closing?: boolean } }) => {
      if (!e?.data?.closing) finish();
    });
    // Filet : ouverture sans animation (lien direct, web) ou événement manqué.
    const timer = setTimeout(finish, 650);
    return () => {
      done = true;
      clearTimeout(timer);
      unsub?.();
    };
  }, [navigation]);
  const hasProperty = !!property;
  useEffect(() => {
    if (loading || !hasProperty || revealed.current) return;
    revealed.current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) {
        reveal.setValue(1);
        return;
      }
      Animated.timing(reveal, {
        toValue: 1,
        duration: 340,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
  }, [loading, hasProperty, reveal]);
  const [loadFailure, setLoadFailure] = useState<LoadFailureKind | null>(null);
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [isFavorited, setIsFavorited] = useState(false);
  const [displayPrice, setDisplayPrice] = useState<number | null>(null);
  const [virtualTourOpen, setVirtualTourOpen] = useState(false);
  const [hostReplyLabel, setHostReplyLabel] = useState<string | null>(null);
  const [amenitiesExpanded, setAmenitiesExpanded] = useState(false);

  // Utiliser les dates de la route si disponibles, sinon utiliser les dates du context
  // Utiliser useMemo pour recalculer quand les valeurs changent
  const checkIn = React.useMemo(() => routeCheckIn || searchDates.checkIn, [routeCheckIn, searchDates.checkIn]);
  const checkOut = React.useMemo(() => routeCheckOut || searchDates.checkOut, [routeCheckOut, searchDates.checkOut]);
  const adults = React.useMemo(() => routeAdults !== undefined ? routeAdults : (searchDates.adults || 1), [routeAdults, searchDates.adults]);
  const children = React.useMemo(() => routeChildren !== undefined ? routeChildren : (searchDates.children || 0), [routeChildren, searchDates.children]);
  const babies = React.useMemo(() => routeBabies !== undefined ? routeBabies : (searchDates.babies || 0), [routeBabies, searchDates.babies]);
  
  const isHost = property && user?.id === property.host_id;

  useEffect(() => {
    const hostId = property?.host_id;
    if (!hostId) {
      setHostReplyLabel(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase.rpc('host_typical_reply_minutes', {
        p_host_id: hostId,
      });
      if (cancelled) return;
      if (error || data == null) {
        setHostReplyLabel(null);
        return;
      }
      setHostReplyLabel(hostReplyPhrase(Number(data), t));
    })();
    return () => {
      cancelled = true;
    };
  }, [property?.host_id, language, t]);

  // Log pour déboguer
  useEffect(() => {
    log('📅 PropertyDetailsScreen - Dates calculées:', {
      routeCheckIn,
      routeCheckOut,
      searchDatesCheckIn: searchDates.checkIn,
      searchDatesCheckOut: searchDates.checkOut,
      searchDatesFull: searchDates,
      finalCheckIn: checkIn,
      finalCheckOut: checkOut,
      finalAdults: adults,
      finalChildren: children,
      finalBabies: babies,
    });
  }, [routeCheckIn, routeCheckOut, searchDates, checkIn, checkOut, adults, children, babies]);

  // Sauvegarder les dates de la route dans le context si elles existent (une seule fois)
  const hasSavedRouteDates = React.useRef(false);
  useEffect(() => {
    if (!hasSavedRouteDates.current && (routeCheckIn || routeCheckOut || routeAdults !== undefined || routeChildren !== undefined || routeBabies !== undefined)) {
      hasSavedRouteDates.current = true;
      saveSearchDates({
        checkIn: routeCheckIn,
        checkOut: routeCheckOut,
        adults: routeAdults,
        children: routeChildren,
        babies: routeBabies,
      });
    }
  }, [routeCheckIn, routeCheckOut, routeAdults, routeChildren, routeBabies]);

  useLayoutEffect(() => {
    // Autre fiche : repartir de ce qu'on connaît déjà d'elle (liste ou visite précédente).
    setProperty(getPropertySeed(propertyId));
    setDisplayPrice(null);
    setLoading(true);
    setLoadFailure(null);
  }, [propertyId]);

  // Lu par référence : un changement de cette fonction ne doit pas recharger la fiche.
  const getPropertyByIdRef = useRef(getPropertyById);
  getPropertyByIdRef.current = getPropertyById;

  const loadProperty = useCallback(async () => {
    if (!propertyId) {
      setLoadFailure('not_found');
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadFailure(null);

    try {
        log('🔍 Chargement de la propriété avec ID:', propertyId);

        const propertyData = await getPropertyByIdRef.current(propertyId);

        log('🔍 [PropertyDetailsScreen] Données de la propriété récupérées:', {
          title: propertyData?.title,
          house_rules: propertyData?.house_rules,
          check_in_time: propertyData?.check_in_time,
          check_out_time: propertyData?.check_out_time,
          amenities: propertyData?.amenities,
          amenitiesCount: propertyData?.amenities?.length || 0,
          custom_amenities: propertyData?.custom_amenities,
          long_stay_discount_enabled: propertyData?.long_stay_discount_enabled,
          long_stay_discount_min_nights: propertyData?.long_stay_discount_min_nights,
          long_stay_discount_percentage: propertyData?.long_stay_discount_percentage,
          discount_enabled: propertyData?.discount_enabled,
          discount_min_nights: propertyData?.discount_min_nights,
          discount_percentage: propertyData?.discount_percentage,
        });

        setProperty(propertyData);
        rememberFullProperty(propertyData);

        if (propertyData?.host_id) {
          log('🔄 Chargement du profil de l\'hôte (async):', propertyData.host_id);
          void getHostProfile(propertyData.host_id);
        }

      } catch (error: unknown) {
        logError('❌ Erreur lors du chargement de la propriété:', error);
        setProperty(null);
        setLoadFailure(classifyLoadError(error, isOffline));
      } finally {
        setLoading(false);
      }
  }, [propertyId, getHostProfile, isOffline]);

  useEffect(() => {
    void loadProperty();
  }, [loadProperty]);

  // Prix du jour. On n'affiche pas le prix de base en attendant, sinon le montant saute
  // quand un prix spécial s'applique. getPriceForDate rend le prix de base en cas d'erreur.
  const pricedPropertyId = property?.id;
  const basePrice = property?.price_per_night;
  useEffect(() => {
    if (!pricedPropertyId) return;
    let cancelled = false;
    void getPriceForDate(pricedPropertyId, new Date(), basePrice || 0).then((price) => {
      if (!cancelled) setDisplayPrice(price);
    });
    return () => {
      cancelled = true;
    };
  }, [pricedPropertyId, basePrice]);

  useEffect(() => {
    if (!property) return;
    const photoUrls = (property.photos || []).map((p) => p.url).filter(Boolean);
    const imageUrls = (property.images || []).filter(Boolean);
    const warmupUrls = Array.from(new Set([...photoUrls, ...imageUrls]))
      .filter((u) => !/\.(mp4|mov|m4v|avi|webm)(\?|$)/i.test(u))
      .map((u) => getGalleryViewerUrl(u))
      .slice(0, 12);
    if (warmupUrls.length > 0) {
      void Image.prefetch(warmupUrls, 'memory-disk');
    }
  }, [property]);


  // useEffect séparé pour gérer les favoris
  useEffect(() => {
    if (property) {
      // Utiliser la fonction synchrone pour une réponse immédiate
      setIsFavorited(isFavoriteSync(property.id));
    }
  }, [property, isFavoriteSync]);

  const saveSheet = useSaveSheet();

  const handleFavoritePress = async () => {
    if (!property) return;

    // Cœur : enregistrer dans Mes favoris (privé) ou dans un voyage de groupe.
    if (featureFlags.group_payment && property.property_type !== 'long_term_rental') {
      requireAuthForFavorites(async () => saveSheet?.openSave({ kind: 'property', id: property.id, title: property.title }));
      return;
    }

    requireAuthForFavorites(async () => {
      try {
        const newFavoriteState = await toggleFavorite(property.id);
        setIsFavorited(newFavoriteState);
      } catch (error: any) {
        Alert.alert(t('common.error'), error.message || t('favorites.error'));
      }
    });
  };

  const handleShareProperty = useCallback(() => {
    if (!property) return;
    shareListingLink({
      url: getPropertyPublicWebUrl(property.id),
      title: property.title || 'AkwaHome',
      introLine: t('listing.sharePropertyLine'),
    });
  }, [property, t]);

  useEffect(() => {
    if (!user || !property || !openBookingModal) return;
    setShowBookingModal(true);
    navigation.setParams({ openBookingModal: undefined } as never);
  }, [user, property, openBookingModal, navigation]);

  const handleBookNow = (pickedVehicleId?: string) => {
    const planId = pickedVehicleId ?? planVehicleId ?? undefined;
    if (pickedVehicleId) setPlanVehicleId(pickedVehicleId);
    log('📅 PropertyDetailsScreen - handleBookNow appelé avec dates:', {
      checkIn,
      checkOut,
      adults,
      children,
      babies,
      searchDates,
    });
    if (!user) {
      (navigation as any).navigate('Auth', {
        returnTo: 'PropertyDetails',
        returnParams: {
          propertyId,
          checkIn: routeCheckIn ?? searchDates.checkIn,
          checkOut: routeCheckOut ?? searchDates.checkOut,
          adults: routeAdults ?? searchDates.adults,
          children: routeChildren ?? searchDates.children,
          babies: routeBabies ?? searchDates.babies,
          openBookingModal: true,
          planVehicleId: planId,
        },
      });
      return;
    }
    setShowBookingModal(true);
  };


  const renderDetailBackButton = () => (
    <TouchableOpacity
      style={[styles.backButton, { top: insets.top + 4 }]}
      onPress={() => (navigation.canGoBack() ? navigation.goBack() : (navigation as any).navigate('Home'))}
      activeOpacity={0.8}
      accessibilityLabel={t('common.back')}
    >
      <Ionicons name="arrow-back" size={24} color="#1e293b" />
    </TouchableOpacity>
  );

  if (loading && !property) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {renderDetailBackButton()}
        <PropertyDetailsSkeleton />
      </SafeAreaView>
    );
  }

  if (loadFailure || !property) {
    const kind = loadFailure ?? 'not_found';
    const title =
      kind === 'not_found'
        ? t('property.loadErrorNotFound')
        : kind === 'offline'
          ? t('common.offline')
          : t('property.loadErrorNetwork');
    const message =
      kind === 'not_found'
        ? t('property.loadErrorNotFoundDesc')
        : kind === 'offline'
          ? t('common.offlineHint')
          : t('property.loadErrorNetworkDesc');

    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        {renderDetailBackButton()}
        <View style={styles.centerContainer}>
          <LoadErrorCard
            kind={kind}
            title={title}
            message={message}
            retryLabel={t('common.retry')}
            onRetry={kind === 'not_found' ? undefined : () => void loadProperty()}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {renderDetailBackButton()}
      <Animated.View
        style={{
          flex: 1,
          opacity: reveal,
          transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
        }}
      >
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
      {/* Galerie d'images par catégories */}
      <View style={styles.imageContainer}>
        {property.photos && property.photos.length > 0 ? (
          <PhotoCategoryDisplay
            photos={property.photos}
            propertyTitle={property.title}
          />
        ) : (
          <PropertyImageCarousel
            images={property.images || []}
            height={300}
            onImagePress={(imageIndex) => {
              log('Image sélectionnée:', imageIndex);
              // Optionnel : ouvrir une vue plein écran des images
            }}
          />
        )}
      </View>

      {/* Informations principales — carte qui remonte sur la galerie */}
      <View style={styles.content}>
        <View style={styles.floatingActions}>
          <TouchableOpacity
            style={styles.floatingActionTouch}
            onPress={handleFavoritePress}
            disabled={favoriteLoading}
            accessibilityRole="button"
            accessibilityLabel={t('favorites.title')}
          >
            <Ionicons
              name={isFavorited ? 'heart' : 'heart-outline'}
              size={20}
              color={isFavorited ? '#e74c3c' : '#64748b'}
            />
          </TouchableOpacity>
          <View style={styles.floatingActionDivider} />
          <TouchableOpacity
            style={styles.floatingActionTouch}
            onPress={handleShareProperty}
            accessibilityRole="button"
            accessibilityLabel={t('common.share')}
          >
            <Ionicons name="share-outline" size={19} color="#1e293b" />
          </TouchableOpacity>
        </View>

        <View style={styles.titleContainer}>
          <View style={styles.titleTextWrap}>
            {facts?.useHeadline ? (
              // Nom court partagé par plusieurs logements (« Oasis Assinie ») : le titre dit ce qu'est le logement.
              <>
                <Text style={styles.titleEyebrow}>
                  {(property.title || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{20E3}]/gu, '').replace(/\s+/g, ' ').trim()}
                </Text>
                <Text style={styles.title}>{facts.headline}</Text>
              </>
            ) : (
              <Text style={styles.title}>
                {localizedListingText(language, property.title, property.title_en)}
              </Text>
            )}
          </View>
        </View>
        
        <View style={styles.locationContainer}>
          <Text style={styles.location}>
            📍 {getPropertyCardLocationLabel(property as any) || t('bookings.locationUnknown')}
          </Text>
        </View>

        {(Number(property.review_count) || 0) > 0 && (
          <View style={styles.ratingContainer}>
            <Text style={styles.rating}>
              ⭐ {(Number(property.rating) || 0).toFixed(1)} ({Number(property.review_count) || 0}{' '}
              {t('property.reviews')})
            </Text>
          </View>
        )}

        <View style={styles.priceContainer}>
          <View style={styles.priceRow}>
            <>
              <Text style={styles.price}>
                {displayPrice !== null ? formatCurrencyPrice(displayPrice, false) : '…'}
              </Text>
              <Text style={styles.priceUnit}>/{t('common.perNight')}</Text>
            </>
          </View>
          {(property.discount_enabled && property.discount_percentage && property.discount_min_nights) || 
           (property.long_stay_discount_enabled && property.long_stay_discount_percentage && property.long_stay_discount_min_nights) ? (
            <View style={styles.discountContainer}>
              {property.discount_enabled && property.discount_percentage && property.discount_min_nights && (
                <Text style={styles.discountText}>
                  🎉 Réduction de {property.discount_percentage}% pour {property.discount_min_nights}+ nuits
                </Text>
              )}
              {property.long_stay_discount_enabled && property.long_stay_discount_percentage && property.long_stay_discount_min_nights && (
                <Text style={styles.discountText}>
                  🏆 Réduction long séjour de {property.long_stay_discount_percentage}% pour {property.long_stay_discount_min_nights}+ nuits
                </Text>
              )}
            </View>
          ) : null}
        </View>

        {normalizeVirtualTourUrl(property.virtual_tour_url ?? null) ? (
          <TouchableOpacity
            style={styles.virtualTourButton}
            onPress={() => setVirtualTourOpen(true)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('property.virtualTourA11y')}
          >
            <Ionicons name="scan-circle-outline" size={24} color="#fff" />
            <Text style={styles.virtualTourButtonText}>{t('property.virtualTour')}</Text>
            <Ionicons name="chevron-forward" size={22} color="#fff" />
          </TouchableOpacity>
        ) : null}

        {/* Description */}
        {(() => {
          const desc = localizedListingText(language, property.description, property.description_en);
          const about = desc ? sanitizePublicDescription(desc) : '';
          return about ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('property.about')}</Text>
              <ExpandableText key={about} text={about} style={styles.description} lineHeight={24} />
            </View>
          ) : null;
        })()}

        {facts ? (
          <ListingBrief
            facts={facts}
            maxGuests={property.max_guests}
            price={property.price_per_night}
            lang={language === 'en' ? 'en' : 'fr'}
            onOpenListing={(id) => (navigation as any).push('PropertyDetails', { propertyId: id })}
          />
        ) : null}

        {(Number(property.review_count) || 0) > 0 ? (
          <PropertyReviews propertyId={property.id} hostId={property.host_id} />
        ) : null}

        {property.amenities && property.amenities.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('property.amenities')}</Text>
            <View style={styles.amenitiesGrid}>
              {(amenitiesExpanded ? property.amenities : property.amenities.slice(0, 6)).map((amenity, idx) => (
                <View
                  key={amenity.id || idx}
                  style={[
                    styles.amenityItem,
                    amenity.icon === '➕' && styles.customAmenityItem
                  ]}
                >
                  <Text style={styles.amenityIcon}>{amenity.icon || '✓'}</Text>
                  <Text style={styles.amenityName}>{amenityLabel(amenity.name, t)}</Text>
                </View>
              ))}
            </View>
            {property.amenities.length > 6 ? (
              <TouchableOpacity
                style={styles.amenitiesMoreBtn}
                onPress={() => setAmenitiesExpanded((open) => !open)}
                accessibilityRole="button"
                accessibilityLabel={
                  amenitiesExpanded
                    ? 'Réduire les équipements'
                    : `Voir ${property.amenities.length - 6} équipements de plus`
                }
              >
                <Text style={styles.amenitiesMoreBtnText}>
                  {amenitiesExpanded
                    ? 'Réduire'
                    : `+${property.amenities.length - 6} équipement${property.amenities.length - 6 > 1 ? 's' : ''}`}
                </Text>
                <Ionicons
                  name={amenitiesExpanded ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color="#1e293b"
                />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}


        {/* Sous l'écran : construit après l'animation d'ouverture, pour qu'elle reste fluide. */}
        {afterOpen ? (
        <>
        {/* Règlement intérieur */}
        {(() => {
          const hasRules = property.check_in_time || property.check_out_time || property.house_rules;
          log('🔍 [PropertyDetailsScreen] Vérification des règles:', {
            check_in_time: property.check_in_time,
            check_out_time: property.check_out_time,
            house_rules: property.house_rules,
            hasRules
          });
          
          return hasRules ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('property.rules')}</Text>
              
              {/* Horaires */}
              {(property.check_in_time || property.check_out_time) && (
                <View style={styles.rulesCard}>
                  <View style={styles.rulesCardHeader}>
                    <Ionicons name="time-outline" size={20} color="#e67e22" />
                    <Text style={styles.rulesCardTitle}>{t('property.schedule')}</Text>
                  </View>
                  <View style={styles.rulesCardContent}>
                    {property.check_in_time && (
                      <Text style={styles.rulesText}>
                        {t('property.checkInTime')} {property.check_in_time.substring(0, 5)}
                      </Text>
                    )}
                    {property.check_out_time && (
                      <Text style={styles.rulesText}>
                        {t('property.checkOutTime')} {property.check_out_time.substring(0, 5)}
                      </Text>
                    )}
                  </View>
                </View>
              )}

              {/* Règles du logement */}
              {property.house_rules && property.house_rules.trim() !== '' && (
                <View style={styles.rulesCard}>
                  <View style={styles.rulesCardHeader}>
                    <Ionicons name="home-outline" size={20} color="#e67e22" />
                    <Text style={styles.rulesCardTitle}>{t('property.houseRules')}</Text>
                  </View>
                  <View style={styles.rulesCardContent}>
                    <Text style={styles.rulesText}>
                      {sanitizePublicDescription(
                        localizedListingText(language, property.house_rules, property.house_rules_en),
                      )}
                    </Text>
                  </View>
                </View>
              )}
            </View>
          ) : null;
        })()}

        {/* Politique d'annulation */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('property.cancellationPolicy')}</Text>
          <View style={styles.rulesCard}>
            <View style={styles.rulesCardHeader}>
              <Ionicons name="document-text-outline" size={20} color="#e67e22" />
              <Text style={styles.rulesCardTitle}>{t('property.cancellationConditions')}</Text>
            </View>
            <View style={styles.rulesCardContent}>
              <Text style={styles.rulesText}>
                {getCancellationPolicyText(property.cancellation_policy ?? undefined, 'property', t)}
              </Text>
            </View>
          </View>
        </View>

        {/* Informations pratiques */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('property.practicalInfo')}</Text>
          <View style={styles.infoGrid}>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>{t('property.type')}</Text>
              <Text style={styles.infoValue}>
                {property.property_type
                  ? getPropertyTypeLabel(property.property_type, t)
                  : t('property.notSpecified')}
              </Text>
            </View>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>{t('property.guests')}</Text>
              <Text style={styles.infoValue}>
                {property.max_guests || t('property.notSpecified')}
              </Text>
            </View>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>{t('property.bedrooms')}</Text>
              <Text style={styles.infoValue}>
                {property.bedrooms || t('property.notSpecified')}
              </Text>
            </View>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>{t('property.bathrooms')}</Text>
              <Text style={styles.infoValue}>
                {property.bathrooms || t('property.notSpecified')}
              </Text>
            </View>
          </View>
        </View>

        {/* Section Hôte (chargement async du profil) */}
        {property && property.host_id && hostProfileLoading && !hostProfile ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('property.yourHost')}</Text>
            <View style={styles.hostLoadingRow}>
              <ActivityIndicator size="small" color="#e67e22" />
              <Text style={styles.hostLoadingText}>{t('common.loading')}</Text>
            </View>
          </View>
        ) : null}
        {property && property.host_id && hostProfile && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('property.yourHost')}</Text>
            <TouchableOpacity
              style={styles.hostCard}
              onPress={() => {
                const nav = navigation as any;
                nav.navigate(
                  'HostProfile',
                  buildHostProfileInternalParams({
                    hostId: property.host_id,
                    propertyOnly: true,
                  }),
                );
              }}
              activeOpacity={0.7}
            >
              <View style={styles.hostInfo}>
                <View style={styles.hostAvatarContainer}>
                  {hostProfile?.avatar_url ? (
                    <Image
                      source={hostProfile.avatar_url}
                      style={styles.hostAvatar}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      priority="low"
                      transition={120}
                    />
                  ) : (
                    <View style={styles.hostAvatarPlaceholder}>
                      <Ionicons name="person" size={24} color="#666" />
                    </View>
                  )}
                </View>
                
                <View style={styles.hostDetails}>
                  <Text style={styles.hostName}>
                    {hostProfile ? `${hostProfile.first_name} ${hostProfile.last_name}` : t('common.loading')}
                  </Text>
                  <Text style={styles.hostTitle}>{t('property.hostOnAkwaHome')}</Text>
                  {hostReplyLabel ? (
                    <Text style={styles.hostReply}>{hostReplyLabel}</Text>
                  ) : null}
                  
                  {/* Statistiques rapides */}
                  {hostProfile && ((hostProfile.total_properties != null && hostProfile.total_properties > 0) || (hostProfile.average_rating != null && hostProfile.average_rating > 0)) && (
                    <View style={styles.hostStats}>
                      {(hostProfile.total_properties != null && hostProfile.total_properties > 0) && (
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation?.();
                            if (property.host_id) {
                              navigation.navigate(
                                'HostProfile',
                                buildHostProfileInternalParams({
                                  hostId: property.host_id,
                                  propertyOnly: true,
                                  showListings: true,
                                  listingsTab: 'properties',
                                  profileContext: 'host',
                                }),
                              );
                            }
                          }}
                          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                        >
                          <Text style={[styles.hostStat, styles.hostStatLink]}>
                            {hostProfile.total_properties > 1
                              ? t('property.propertiesCount_other', {
                                  count: String(hostProfile.total_properties),
                                })
                              : t('property.propertiesCount_one', {
                                  count: String(hostProfile.total_properties),
                                })}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {(hostProfile.average_rating != null && hostProfile.average_rating > 0) && (
                        <Text style={styles.hostStat}>
                          ⭐ {hostProfile.average_rating}/5
                        </Text>
                      )}
                    </View>
                  )}
                  
                  {hostProfile?.bio && (
                    <Text style={styles.hostBio} numberOfLines={2}>
                      {sanitizePublicDescription(hostProfile.bio)}
                    </Text>
                  )}
                </View>
                
                <View style={styles.hostAction}>
                  <Ionicons name="chevron-forward" size={20} color="#2E7D32" />
                </View>
              </View>
            </TouchableOpacity>
            {publicCohosts.length > 0 ? (
              <View style={styles.cohostRow}>
                <View style={styles.cohostAvatars}>
                  {publicCohosts.map((c, i) =>
                    c.avatar_url ? (
                      <Image
                        key={i}
                        source={c.avatar_url}
                        style={[styles.cohostAvatar, i > 0 && styles.cohostAvatarOverlap]}
                        contentFit="cover"
                      />
                    ) : (
                      <View key={i} style={[styles.cohostAvatar, styles.cohostInitial, i > 0 && styles.cohostAvatarOverlap]}>
                        <Text style={styles.cohostInitialText}>{c.first_name.charAt(0).toUpperCase()}</Text>
                      </View>
                    ),
                  )}
                </View>
                <Text style={styles.cohostText} numberOfLines={1}>
                  {publicCohosts.length > 1 ? 'Co-hôtes' : 'Co-hôte'} : {publicCohosts.map((c) => c.first_name).join(', ')}
                </Text>
              </View>
            ) : null}
          </View>
        )}

        {/* Localisation sur la carte */}
        {(() => {
          // Extraire les coordonnées avec priorité: property.latitude/longitude > location.latitude/longitude > locations.latitude/longitude
          const location = typeof property.location === 'object' && property.location !== null 
            ? property.location 
            : (property as any).locations;
          
          const lat = property.latitude 
            || (location && 'latitude' in location ? (location as any).latitude : null)
            || (property as any).locations?.latitude
            || (property as any).neighborhood?.latitude
            || (property as any).city?.latitude;
          
          const lng = property.longitude 
            || (location && 'longitude' in location ? (location as any).longitude : null)
            || (property as any).locations?.longitude
            || (property as any).neighborhood?.longitude
            || (property as any).city?.longitude;
          
          // Libellé hiérarchique : lieu, commune, ville
          const locationName =
            getPropertyCardLocationLabel(property as any) ||
            (location && 'name' in location ? (location as any).name : undefined) ||
            (typeof property.location === 'string' ? property.location : undefined) ||
            (property as any).locations?.name ||
            (property as any).neighborhood?.name ||
            (property as any).city?.name;

          const locationType = location && 'type' in location ? (location as any).type : null;
          const cityName = locationType === 'city' ? (location as any).name : undefined;
          const neighborhoodName =
            locationType === 'neighborhood' || locationType === 'commune'
              ? (location as any).name
              : undefined;
          
          // Log pour déboguer
          log('🗺️ [PropertyDetailsScreen] Coordonnées extraites:', {
            propertyLatitude: property.latitude,
            propertyLongitude: property.longitude,
            locationLatitude: location && 'latitude' in location ? (location as any).latitude : null,
            locationLongitude: location && 'longitude' in location ? (location as any).longitude : null,
            locationsLatitude: (property as any).locations?.latitude,
            locationsLongitude: (property as any).locations?.longitude,
            finalLatitude: lat,
            finalLongitude: lng,
            locationName,
            locationType,
            cityName,
            neighborhoodName
          });
          
          return (
            <PropertyMap
              latitude={lat}
              longitude={lng}
              locationName={locationName}
              cityName={cityName}
              neighborhoodName={neighborhoodName}
            />
          );
        })()}

        {/* Sous « Où vous dormirez » : d'autres logements selon la recherche (même modèle que le site) */}
        {property.property_type !== 'long_term_rental' ? (
          <SuggestedStays
            propertyId={property.id}
            locationId={(property as any).location_id ?? (property as any).location?.id ?? null}
            checkIn={checkIn ?? null}
            checkOut={checkOut ?? null}
            guests={(adults || 0) + (children || 0) || null}
            onOpen={(pid) =>
              (navigation as any).push('PropertyDetails', {
                propertyId: pid,
                checkIn,
                checkOut,
                adults,
                children,
                babies,
              })
            }
          />
        ) : null}

        {/* Le Plan : voitures avec chauffeur de la ville, sous les autres logements */}
        {featureFlags.group_payment && property.property_type !== 'long_term_rental' ? (
          <PropertyPlanCars
            propertyId={property.id}
            locationId={(property as any).location_id ?? (property as any).location?.id ?? null}
            onPick={(vid) => handleBookNow(vid)}
          />
        ) : null}

        {user?.id !== property.host_id ? (
          <ReportLink targetType="property" targetId={property.id} />
        ) : null}
        </>
        ) : null}
      </View>
      </ScrollView>
      </Animated.View>

      <View style={[styles.actionBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={styles.actionPrice}>
          <Text style={styles.actionPriceValue} numberOfLines={1}>
            {displayPrice !== null ? formatCurrencyPrice(displayPrice, false) : '…'}
          </Text>
          <Text style={styles.actionPriceUnit}>{t('common.perNight')}</Text>
        </View>
        <ContactHostButton
          property={property}
          variant="outline"
          size="small"
          label={t('property.contact')}
          accentColor="#1c1917"
          showIcon={false}
          style={styles.contactButton}
          openInStack
        />
        <TouchableOpacity style={styles.bookButton} onPress={() => handleBookNow()} activeOpacity={0.88}>
          <Text style={styles.bookButtonText} numberOfLines={1}>{t('property.reserve')}</Text>
        </TouchableOpacity>
      </View>

      {/* Modal de réservation (montée après l'ouverture, ou tout de suite si on la demande) */}
      {property && (afterOpen || showBookingModal) && (
        <BookingModal
          visible={showBookingModal}
          onClose={() => setShowBookingModal(false)}
          property={property}
          initialCheckIn={checkIn}
          initialCheckOut={checkOut}
          initialAdults={adults}
          initialChildren={children}
          initialBabies={babies}
          initialPlanVehicleId={planVehicleId}
          initialGroupShares={planShares ?? null}
          planShareCode={planShareCode ?? null}
          trip={tripParam ?? null}
          onDatesChange={(dates) => {
            // Sauvegarder les dates dans le context (qui les sauvegarde aussi dans AsyncStorage)
            saveSearchDates(dates);
          }}
        />
      )}

      {property ? (
        <Modal
          visible={virtualTourOpen}
          animationType="slide"
          onRequestClose={() => setVirtualTourOpen(false)}
        >
          <SafeAreaView style={styles.virtualTourModalRoot} edges={['top', 'bottom']}>
            <View style={styles.virtualTourHeader}>
              <TouchableOpacity onPress={() => setVirtualTourOpen(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <Text style={styles.virtualTourHeaderAction}>{t('common.close')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  const u = normalizeVirtualTourUrl(property.virtual_tour_url ?? null);
                  if (u) Linking.openURL(u);
                }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Text style={styles.virtualTourHeaderAction}>{t('property.openInBrowser')}</Text>
              </TouchableOpacity>
            </View>
            {normalizeVirtualTourUrl(property.virtual_tour_url ?? null) ? (
              <WebView
                source={{ uri: normalizeVirtualTourUrl(property.virtual_tour_url ?? null)! }}
                style={styles.virtualTourWebView}
                startInLoadingState
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
              />
            ) : null}
          </SafeAreaView>
        </Modal>
      ) : null}
      
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  backButton: {
    position: 'absolute',
    left: 16,
    zIndex: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 3,
  },
  scrollView: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
    paddingHorizontal: 24,
  },
  imageContainer: {
    position: 'relative',
  },
  mainImage: {
    height: 300,
  },
  imageIndicators: {
    position: 'absolute',
    bottom: 15,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  indicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.5)',
  },
  activeIndicator: {
    backgroundColor: '#fff',
  },
  content: {
    marginTop: -14,
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 4,
    backgroundColor: '#fff',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 4,
  },
  floatingActions: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -16,
    marginBottom: 10,
    paddingVertical: 5,
    paddingHorizontal: 2,
    backgroundColor: '#fff',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(15, 23, 42, 0.06)',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 3,
  },
  floatingActionTouch: {
    paddingVertical: 4,
    paddingHorizontal: 14,
  },
  floatingActionDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    backgroundColor: '#e2e8f0',
  },
  titleTextWrap: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
    paddingBottom: 2,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 10,
    flexShrink: 1,
  },
  titleEyebrow: {
    fontSize: 14,
    fontWeight: '500',
    color: '#64748b',
    marginBottom: 2,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    marginLeft: 4,
    gap: 4,
  },
  iconHeaderButton: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: '#f8f9fa',
  },
  locationContainer: {
    marginBottom: 10,
  },
  location: {
    fontSize: 16,
    color: '#6c757d',
  },
  ratingContainer: {
    marginBottom: 15,
  },
  rating: {
    fontSize: 14,
    color: '#6c757d',
  },
  priceContainer: {
    marginBottom: 20,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  discountContainer: {
    marginTop: 8,
    backgroundColor: '#e8f5e8',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  discountText: {
    fontSize: 14,
    color: '#2E7D32',
    fontWeight: '500',
  },
  price: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#e67e22',
  },
  priceUnit: {
    fontSize: 16,
    color: '#6c757d',
    marginLeft: 5,
  },
  virtualTourButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#2E7D32',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 20,
  },
  virtualTourButtonText: {
    flex: 1,
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  virtualTourModalRoot: {
    flex: 1,
    backgroundColor: '#fff',
  },
  virtualTourHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e9ecef',
  },
  virtualTourHeaderAction: {
    fontSize: 15,
    fontWeight: '600',
    color: '#2E7D32',
  },
  virtualTourWebView: {
    flex: 1,
  },
  section: {
    marginBottom: 25,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 15,
  },
  description: {
    fontSize: 16,
    color: '#6c757d',
    lineHeight: 24,
  },
  amenitiesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 15,
  },
  amenityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    minWidth: '45%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  amenityIcon: {
    fontSize: 20,
    marginRight: 8,
  },
  amenityName: {
    fontSize: 14,
    color: '#2c3e50',
    flex: 1,
  },
  customAmenityItem: {
    borderLeftWidth: 3,
    borderLeftColor: '#e67e22',
  },
  amenitiesMoreBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  amenitiesMoreBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1e293b',
  },
  rulesCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  rulesCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  rulesCardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2c3e50',
    marginLeft: 8,
  },
  rulesCardContent: {
    paddingLeft: 28,
  },
  rulesText: {
    fontSize: 14,
    color: '#6c757d',
    lineHeight: 20,
    marginBottom: 4,
    // Préserver les sauts de ligne
    flexWrap: 'wrap',
  },
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 15,
  },
  infoItem: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 8,
    minWidth: '45%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  infoLabel: {
    fontSize: 12,
    color: '#6c757d',
    marginBottom: 5,
  },
  infoValue: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
    backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e5e7eb',
  },
  actionPrice: {
    flex: 1,
    minWidth: 0,
  },
  actionPriceValue: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1c1917',
    letterSpacing: -0.2,
  },
  actionPriceUnit: {
    marginTop: 1,
    fontSize: 12,
    color: '#78716c',
  },
  bookButton: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: '#e67e22',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  contactButton: {
    height: 44,
    paddingHorizontal: 16,
    paddingVertical: 0,
    borderWidth: 1,
    borderColor: '#1c1917',
    backgroundColor: '#fff',
    borderRadius: 8,
  },
  loadingText: {
    fontSize: 18,
    color: '#6c757d',
  },
  errorText: {
    fontSize: 18,
    color: '#dc3545',
  },
  cohostRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 8 },
  cohostAvatars: { flexDirection: 'row' },
  cohostAvatar: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#fff' },
  cohostAvatarOverlap: { marginLeft: -6 },
  cohostInitial: { backgroundColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  cohostInitialText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  cohostText: { flex: 1, fontSize: 14, color: '#64748b' },
  hostCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  hostInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  hostAvatarContainer: {
    marginRight: 12,
  },
  hostAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: '#2E7D32',
  },
  hostAvatarPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#2E7D32',
  },
  hostDetails: {
    flex: 1,
  },
  hostName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 2,
  },
  hostTitle: {
    fontSize: 14,
    color: '#2E7D32',
    fontWeight: '600',
    marginBottom: 4,
  },
  hostReply: {
    fontSize: 13,
    lineHeight: 18,
    color: '#475569',
    marginBottom: 4,
  },
  hostLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
  },
  hostLoadingText: {
    fontSize: 14,
    color: '#64748b',
  },
  hostBio: {
    fontSize: 14,
    color: '#666',
    lineHeight: 18,
  },
  hostAction: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  hostStats: {
    flexDirection: 'row',
    marginTop: 4,
    gap: 12,
  },
  hostStat: {
    fontSize: 12,
    color: '#2E7D32',
    backgroundColor: '#E8F5E8',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    fontWeight: '500',
  },
  hostStatLink: {
    textDecorationLine: 'underline',
  },
  // Styles pour les avis (défilement horizontal)
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  reviewUserInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  reviewUserAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2E7D32',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  reviewUserInitial: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  reviewUserDetails: {
    flex: 1,
  },
  reviewUserName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  reviewStars: {
    flexDirection: 'row',
  },
  reviewStar: {
    fontSize: 14,
    marginRight: 2,
  },
  reviewStarFilled: {
    color: '#ffc107',
  },
  reviewStarEmpty: {
    color: '#e9ecef',
  },
  reviewDate: {
    fontSize: 12,
    color: '#6c757d',
    marginLeft: 8,
  },
  reviewComment: {
    fontSize: 15,
    color: '#333',
    lineHeight: 22,
    fontStyle: 'italic',
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#2E7D32',
    marginTop: 8,
  },
  reviewsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  averageRatingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  starsContainer: {
    flexDirection: 'row',
    gap: 2,
  },
  averageStar: {
    fontSize: 14,
  },
  averageStarFilled: {
    color: '#ffc107',
  },
  averageStarEmpty: {
    color: '#e9ecef',
  },
  averageRatingText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  reviewCountText: {
    fontSize: 14,
    color: '#6c757d',
  },
  reviewsScrollContainer: {
    paddingRight: 20,
  },
  reviewItem: {
    width: 320,
    marginRight: 16,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  hostResponseContainer: {
    marginTop: 16,
    padding: 12,
    backgroundColor: '#f0f7f0',
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#2E7D32',
  },
  hostResponseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 6,
  },
  hostResponseLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2E7D32',
  },
  hostResponseText: {
    fontSize: 14,
    color: '#333',
    lineHeight: 20,
    marginBottom: 8,
  },
  hostResponseDate: {
    fontSize: 12,
    color: '#666',
  },
  respondButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2E7D32',
    backgroundColor: '#fff',
    gap: 6,
  },
  respondButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2E7D32',
  },
  editResponseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  editResponseButtonText: {
    fontSize: 12,
    color: '#2E7D32',
    fontWeight: '500',
  },
  reviewsLoadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 12,
  },
  reviewsLoadingText: {
    fontSize: 16,
    color: '#666',
  },
  noReviewsContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  noReviewsIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  noReviewsText: {
    fontSize: 16,
    color: '#6c757d',
    textAlign: 'center',
  },
});

export default PropertyDetailsScreen;
