import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ReportLink } from '../components/ReportModal';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  Pressable,
  Alert,
  ActivityIndicator,
  Dimensions,
  Platform,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { RouteProp, useRoute, useNavigation, useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../types';
import { useVehicles } from '../hooks/useVehicles';
import { Vehicle } from '../types';
import { useCurrency } from '../hooks/useCurrency';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../services/AuthContext';
import ContactOwnerButton from '../components/ContactOwnerButton';
import HostProfileModal from '../components/HostProfileModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { safeGoBack } from '../utils/navigation';
import { VEHICLE_COLORS } from '../constants/colors';
import { getCancellationPolicyText } from '../utils/cancellationPolicy';
import { vehicleFeatureLabel } from '../catalog/vehicleFeatureCatalog';
import { sanitizePublicDescription } from '../utils/sanitizePublicDescription';
import AppVideo from '../components/AppVideo';
import { getVehicleGalleryUrls, isVideoUrl } from '../utils/media';
import { getVehiclePublicWebUrl, shareListingLink } from '../utils/shareListingLink';
import { useNetwork } from '../contexts/NetworkContext';
import { classifyLoadError, type LoadFailureKind } from '../utils/loadError';
import LoadErrorCard from '../components/LoadErrorCard';
import { formatCardLocationLabel } from '../utils/locationLabel';
import PropertyMap from '../components/PropertyMap';
import SuggestedVehicles from '../components/SuggestedVehicles';
import SuggestedStays from '../components/SuggestedStays';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { useSaveSheet } from '../components/trips/SaveSheet';
import { useVehicleFavorites } from '../hooks/useVehicleFavorites';

type VehicleDetailsRouteProp = RouteProp<RootStackParamList, 'VehicleDetails'>;

const { width } = Dimensions.get('window');

const VehicleDetailsScreen: React.FC = () => {
  const route = useRoute<VehicleDetailsRouteProp>();
  const navigation = useNavigation();
  const { flags: featureFlags } = useFeatureFlags();
  const { vehicleId } = route.params;
  const { getVehicleById } = useVehicles();
  const { formatPrice, refreshCurrency } = useCurrency();
  const { t } = useLanguage();
  const { user } = useAuth();
  const { isOffline } = useNetwork();
  // Cœur : Mes favoris (privé) ou un voyage de groupe.
  const { toggleFavorite: toggleVehicleFavorite, isFavoriteSync: isVehicleFavorite } = useVehicleFavorites();
  const saveSheet = useSaveSheet();
  
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailure, setLoadFailure] = useState<LoadFailureKind | null>(null);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [showHostProfile, setShowHostProfile] = useState(false);
  const galleryListRef = useRef<FlatList<string>>(null);
  const bookPressLockRef = useRef(false);
  const galleryUrls = vehicle ? getVehicleGalleryUrls(vehicle) : [];

  useEffect(() => {
    setCurrentImageIndex(0);
  }, [vehicleId]);

  const goToGalleryIndex = useCallback(
    (index: number) => {
      if (galleryUrls.length === 0) return;
      const clamped = Math.max(0, Math.min(index, galleryUrls.length - 1));
      setCurrentImageIndex(clamped);
      galleryListRef.current?.scrollToOffset({ offset: clamped * width, animated: true });
    },
    [galleryUrls.length, width]
  );

  const handleGalleryPrev = useCallback(() => {
    const len = galleryUrls.length;
    if (len <= 1) return;
    const newIndex = currentImageIndex > 0 ? currentImageIndex - 1 : len - 1;
    goToGalleryIndex(newIndex);
  }, [galleryUrls.length, currentImageIndex, goToGalleryIndex]);

  const handleGalleryNext = useCallback(() => {
    const len = galleryUrls.length;
    if (len <= 1) return;
    const newIndex = currentImageIndex < len - 1 ? currentImageIndex + 1 : 0;
    goToGalleryIndex(newIndex);
  }, [galleryUrls.length, currentImageIndex, goToGalleryIndex]);

  useFocusEffect(
    React.useCallback(() => {
      refreshCurrency();
    }, [refreshCurrency])
  );

  const handleShareVehicle = useCallback(() => {
    if (!vehicle) return;
    const title =
      (vehicle.title && String(vehicle.title)) ||
      [vehicle.brand, vehicle.model].filter(Boolean).join(' ') ||
      'AkwaHome';
    shareListingLink({
      url: getVehiclePublicWebUrl(vehicle.id),
      title,
      introLine: t('listing.shareVehicleLine'),
    });
  }, [vehicle, t]);

  const loadVehicle = useCallback(async () => {
    if (!vehicleId) {
      setLoadFailure('not_found');
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadFailure(null);

    try {
      const vehicleData = await getVehicleById(vehicleId);
      if (!vehicleData) {
        setVehicle(null);
        setLoadFailure('not_found');
        return;
      }
      setVehicle(vehicleData);
    } catch (error: unknown) {
      console.error('Erreur lors du chargement du véhicule:', error);
      setVehicle(null);
      setLoadFailure(classifyLoadError(error, isOffline));
    } finally {
      setLoading(false);
    }
  }, [vehicleId, getVehicleById, isOffline]);

  useEffect(() => {
    void loadVehicle();
  }, [loadVehicle]);

  const handleBookVehicle = useCallback(() => {
    if (bookPressLockRef.current) return;
    bookPressLockRef.current = true;
    setTimeout(() => {
      bookPressLockRef.current = false;
    }, 500);

    if (!vehicle) return;

    if (!user) {
      Alert.alert(
        t('auth.loginRequired'),
        t('vehicleDetails.loginRequiredBook'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('auth.signIn'),
            onPress: () =>
              (navigation as any).navigate('Auth', {
                returnTo: 'VehicleBooking',
                returnParams: { vehicleId: vehicle.id },
              }),
          },
        ],
      );
      return;
    }
    navigation.navigate('VehicleBooking' as never, { vehicleId: vehicle.id } as never);
  }, [navigation, user, vehicle, t]);

  useEffect(() => {
    if (!galleryUrls || galleryUrls.length === 0) return;
    const firstImages = galleryUrls.filter((u) => !isVideoUrl(u)).slice(0, 6);
    if (firstImages.length > 0) {
      void ExpoImage.prefetch(firstImages, 'memory-disk');
    }
  }, [galleryUrls]);

  const renderVehicleBackButton = () => (
    <SafeAreaView style={styles.headerContainer} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => safeGoBack(navigation, 'Vehicles')}
          accessibilityLabel={t('common.back')}
        >
          <View style={styles.backButtonCircle}>
            <Ionicons name="arrow-back" size={22} color="#1e293b" />
          </View>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );

  if (loading && !vehicle) {
    return (
      <View style={styles.safeArea}>
        {renderVehicleBackButton()}
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={VEHICLE_COLORS.primary} />
        </View>
      </View>
    );
  }

  if (loadFailure || !vehicle) {
    const kind = loadFailure ?? 'not_found';
    const title =
      kind === 'not_found'
        ? t('vehicle.loadErrorNotFound')
        : kind === 'offline'
          ? t('common.offline')
          : t('vehicle.loadErrorNetwork');
    const message =
      kind === 'not_found'
        ? t('vehicle.loadErrorNotFoundDesc')
        : kind === 'offline'
          ? t('common.offlineHint')
          : t('vehicle.loadErrorNetworkDesc');

    return (
      <View style={styles.safeArea}>
        {renderVehicleBackButton()}
        <View style={styles.errorContainer}>
          <LoadErrorCard
            kind={kind}
            title={title}
            message={message}
            retryLabel={t('common.retry')}
            onRetry={kind === 'not_found' ? undefined : () => void loadVehicle()}
          />
        </View>
      </View>
    );
  }

  const isOwner = user?.id === vehicle.owner_id;

  return (
    <View style={styles.safeArea}>
      {/* Header moderne avec gradient */}
      <SafeAreaView style={styles.headerContainer} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => safeGoBack(navigation, 'Vehicles')}
          >
            <View style={styles.backButtonCircle}>
              <Ionicons name="arrow-back" size={20} color="#1a1a1a" />
            </View>
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {(() => {
                if (vehicle.title) return String(vehicle.title);
                const parts = [vehicle.brand, vehicle.model].filter(Boolean);
                return parts.length > 0 ? parts.join(' ') : t('vehicleDetails.vehicle');
              })()}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.headerShareButton, { marginRight: 8 }]}
            onPress={() => {
              if (!user) {
                (navigation as any).navigate('Auth');
                return;
              }
              saveSheet?.openSave({
                kind: 'vehicle',
                id: vehicle.id,
                title: (vehicle as any).title || `${vehicle.brand || ''} ${vehicle.model || ''}`.trim() || 'Voiture',
              });
            }}
            accessibilityRole="button"
            accessibilityLabel="Enregistrer"
          >
            <View style={styles.backButtonCircle}>
              <Ionicons
                name={isVehicleFavorite(vehicle.id) ? 'heart' : 'heart-outline'}
                size={20}
                color={isVehicleFavorite(vehicle.id) ? '#e11d48' : '#1a1a1a'}
              />
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerShareButton}
            onPress={handleShareVehicle}
            accessibilityRole="button"
            accessibilityLabel={t('common.share')}
          >
            <View style={styles.backButtonCircle}>
              <Ionicons name="share-outline" size={20} color="#1a1a1a" />
            </View>
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      <ScrollView 
        style={styles.container} 
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        {/* Images avec overlay gradient — FlatList + nestedScrollEnabled : défilement horizontal fiable sur Android */}
        {galleryUrls.length > 0 && (
          <View style={styles.imageContainer}>
            <FlatList
              ref={galleryListRef}
              data={galleryUrls}
              horizontal
              pagingEnabled
              nestedScrollEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(_, index) => `vehicle-gallery-${index}`}
              getItemLayout={(_, index) => ({
                length: width,
                offset: width * index,
                index,
              })}
              onMomentumScrollEnd={(event) => {
                const index = Math.round(event.nativeEvent.contentOffset.x / width);
                setCurrentImageIndex(index);
              }}
              style={styles.imageScrollView}
              renderItem={({ item: imageUrl, index }) => (
                <View style={{ width, height: 280 }}>
                  {isVideoUrl(imageUrl) ? (
                    <AppVideo
                      source={{ uri: imageUrl }}
                      style={styles.mainImage}
                      contentFit="cover"
                      nativeControls
                      shouldPlay={false}
                    />
                  ) : (
                    <ExpoImage
                      source={imageUrl}
                      style={styles.mainImage}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      priority={index === 0 ? 'high' : 'normal'}
                      transition={120}
                    />
                  )}
                </View>
              )}
            />
            {galleryUrls.length > 1 && (
              <>
                <TouchableOpacity
                  style={[styles.galleryNavButton, styles.galleryNavButtonLeft]}
                  onPress={handleGalleryPrev}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={t('vehicleDetails.prevPhoto')}
                  hitSlop={{ top: 12, bottom: 12, left: 8, right: 20 }}
                >
                  <Ionicons name="chevron-back" size={28} color="#fff" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.galleryNavButton, styles.galleryNavButtonRight]}
                  onPress={handleGalleryNext}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={t('vehicleDetails.nextPhoto')}
                  hitSlop={{ top: 12, bottom: 12, left: 20, right: 8 }}
                >
                  <Ionicons name="chevron-forward" size={28} color="#fff" />
                </TouchableOpacity>
              </>
            )}
            {galleryUrls.length > 1 && (
              <View style={styles.imageIndicators}>
                {galleryUrls.map((_, index) => (
                  <View
                    key={index}
                    style={[
                      styles.indicator,
                      index === currentImageIndex && styles.activeIndicator,
                    ]}
                  />
                ))}
              </View>
            )}
            {galleryUrls.length > 1 && (
              <View style={styles.photoCountBadge}>
                <Ionicons name="images" size={14} color="#fff" />
                <Text style={styles.photoCountText}>
                  {String(currentImageIndex + 1)}/{String(galleryUrls.length)}
                </Text>
              </View>
            )}
          </View>
        )}

        <View style={styles.content}>
          {/* Titre et prix - Design moderne */}
          <View style={styles.titleSection}>
            <View style={styles.titleRow}>
              <View style={styles.titleContainer}>
                <Text style={styles.title}>
                  {(() => {
                    const parts = [vehicle.brand, vehicle.model, vehicle.year].filter(Boolean);
                    return parts.length > 0 ? parts.join(' ') : t('vehicleDetails.vehicle');
                  })()}
                </Text>
                {vehicle.title ? (
                  <Text style={styles.subtitle}>{String(vehicle.title)}</Text>
                ) : null}
              </View>
            </View>
            
            {/* Prix avec design moderne */}
            <View style={styles.priceCard}>
              <View style={styles.priceRow}>
                <View>
                  <Text style={styles.priceLabel}>{t('vehicleDetails.pricePerDay')}</Text>
                  <View style={styles.priceValueRow}>
                    <Text style={styles.price}>{formatPrice(vehicle.price_per_day) || '0 FCFA'}</Text>
                    <Text style={styles.priceUnit}>{t('vehicleDetails.perDay')}</Text>
                  </View>
                  {vehicle.hourly_rental_enabled && vehicle.price_per_hour && (
                    <View style={styles.priceValueRow}>
                      <Text style={[styles.price, styles.priceHourly]}>{formatPrice(vehicle.price_per_hour) || '0 FCFA'}</Text>
                      <Text style={styles.priceUnit}>{t('vehicleDetails.perHour')}</Text>
                    </View>
                  )}
                </View>
                {(vehicle.rating > 0) ? (
                  <View style={styles.ratingBadge}>
                    <Ionicons name="star" size={16} color="#FFD700" />
                    <Text style={styles.ratingText}>{vehicle.rating && vehicle.rating > 0 ? String(vehicle.rating.toFixed(1)) : '0.0'}</Text>
                    {(vehicle.review_count || 0) > 0 ? (
                      <Text style={styles.reviewCountText}>({String(vehicle.review_count || 0)})</Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
              
              {/* Prix alternatifs */}
              {((vehicle.price_per_week && vehicle.price_per_week > 0) || (vehicle.price_per_month && vehicle.price_per_month > 0)) ? (
                <View style={styles.altPricesRow}>
                  {vehicle.price_per_week && vehicle.price_per_week > 0 ? (
                    <View style={styles.altPriceItem}>
                      <Text style={styles.altPriceValue}>{formatPrice(vehicle.price_per_week) || '0 FCFA'}</Text>
                      <Text style={styles.altPriceLabel}>{t('vehicleDetails.perWeek')}</Text>
                    </View>
                  ) : null}
                  {vehicle.price_per_month && vehicle.price_per_month > 0 ? (
                    <View style={styles.altPriceItem}>
                      <Text style={styles.altPriceValue}>{formatPrice(vehicle.price_per_month) || '0 FCFA'}</Text>
                      <Text style={styles.altPriceLabel}>{t('vehicleDetails.perMonth')}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              
              {/* Caution */}
              {vehicle.security_deposit && vehicle.security_deposit > 0 ? (
                <View style={styles.depositRow}>
                  <Ionicons name="shield-checkmark-outline" size={16} color={VEHICLE_COLORS.primary} />
                  <Text style={styles.depositLabel}>{t('vehicleDetails.deposit')}:</Text>
                  <Text style={styles.depositValue}>{formatPrice(vehicle.security_deposit)}</Text>
                </View>
              ) : null}
            </View>

            {/* Localisation et note */}
            <View style={styles.metaRow}>
              {vehicle.location ? (
                <View style={styles.metaItem}>
                  <Ionicons name="location" size={16} color={VEHICLE_COLORS.primary} />
                  <Text style={styles.metaText}>
                    {formatCardLocationLabel(vehicle.location as any) ||
                      vehicle.location?.name ||
                      t('vehicleDetails.locationUnspecified')}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Bouton voir profil propriétaire - Placé en haut pour plus de visibilité */}
          {(vehicle.owner?.user_id || vehicle.owner_id) && !isOwner && (
            <View style={styles.section}>
              <TouchableOpacity
                style={styles.ownerProfileButton}
                onPress={() => setShowHostProfile(true)}
                activeOpacity={0.7}
              >
                <View style={styles.ownerProfileButtonContent}>
                  <View style={styles.ownerProfileIconContainer}>
                    <Ionicons name="person-circle-outline" size={24} color="#2563eb" />
                  </View>
                  <View style={styles.ownerProfileButtonTextContainer}>
                    <Text style={styles.ownerProfileButtonTitle}>{t('vehicleDetails.seeOwnerProfile')}</Text>
                    {vehicle.owner && (vehicle.owner.first_name || vehicle.owner.last_name) ? (
                      <Text style={styles.ownerProfileButtonSubtitle}>
                        {vehicle.owner.first_name || ''} {vehicle.owner.last_name || ''}
                      </Text>
                    ) : (
                      <Text style={styles.ownerProfileButtonSubtitle}>
                        {t('vehicleDetails.learnMoreOwner')}
                      </Text>
                    )}
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#2563eb" />
                </View>
              </TouchableOpacity>
            </View>
          )}

          {/* Réductions disponibles - Design amélioré */}
          {((vehicle.discount_enabled === true) || (vehicle.long_stay_discount_enabled === true)) ? (
            <View style={styles.discountSection}>
              {((vehicle.discount_enabled === true) && vehicle.discount_min_days && vehicle.discount_min_days > 0 && vehicle.discount_percentage) ? (
                <View style={[styles.discountCard, styles.discountCardGreen]}>
                  <View style={styles.discountIconContainer}>
                    <Ionicons name="pricetag" size={20} color="#10b981" />
                  </View>
                  <View style={styles.discountContent}>
                    <Text style={styles.discountTitle}>{t('vehicleDetails.discountAvailable')}</Text>
                    <Text style={styles.discountDescription}>
                      {t('vehicleDetails.discountFromDays', {
                        pct: String(vehicle.discount_percentage || 0),
                        days: String(vehicle.discount_min_days || 0),
                        plural: (vehicle.discount_min_days || 0) > 1 ? 's' : '',
                      })}
                    </Text>
                  </View>
                </View>
              ) : null}
              {((vehicle.long_stay_discount_enabled === true) && vehicle.long_stay_discount_min_days && vehicle.long_stay_discount_min_days > 0 && vehicle.long_stay_discount_percentage) ? (
                <View style={[styles.discountCard, styles.discountCardBlue]}>
                  <View style={styles.discountIconContainer}>
                    <Ionicons name="calendar" size={20} color="#3b82f6" />
                  </View>
                  <View style={styles.discountContent}>
                    <Text style={styles.discountTitle}>{t('vehicleDetails.longStayDiscount')}</Text>
                    <Text style={styles.discountDescription}>
                      {t('vehicleDetails.discountFromDays', {
                        pct: String(vehicle.long_stay_discount_percentage || 0),
                        days: String(vehicle.long_stay_discount_min_days || 0),
                        plural: (vehicle.long_stay_discount_min_days || 0) > 1 ? 's' : '',
                      })}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Options spéciales - Design moderne */}
          {(((vehicle as any).with_driver === true) || ((vehicle as any).has_insurance === true) || ((vehicle as any).requires_license === true)) ? (
            <View style={styles.optionsSection}>
              <Text style={styles.sectionTitle}>{t('vehicleDetails.optionsConditions')}</Text>
              <View style={styles.optionsGrid}>
                {((vehicle as any).with_driver === true) ? (
                  <View style={styles.optionCard}>
                    <View style={[styles.optionIconContainer, { backgroundColor: '#dbeafe' }]}>
                      <Ionicons name="person" size={24} color="#3b82f6" />
                    </View>
                    <Text style={styles.optionTitle}>{t('vehicleDetails.driver')}</Text>
                    <Text style={styles.optionDescription}>{t('vehicleDetails.available')}</Text>
                  </View>
                ) : null}
                {((vehicle as any).has_insurance === true) ? (
                  <View style={styles.optionCard}>
                    <View style={[styles.optionIconContainer, { backgroundColor: '#d1fae5' }]}>
                      <Ionicons name="shield-checkmark" size={24} color="#10b981" />
                    </View>
                    <Text style={styles.optionTitle}>{t('vehicleDetails.insured')}</Text>
                    {(vehicle as any).insurance_details ? (
                      <Text style={styles.optionDescription} numberOfLines={2}>
                        {String((vehicle as any).insurance_details || '')}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                {((vehicle as any).requires_license === true) ? (
                  <View style={styles.optionCard}>
                    <View style={[styles.optionIconContainer, { backgroundColor: '#fef3c7' }]}>
                      <Ionicons name="document-text" size={24} color="#f59e0b" />
                    </View>
                    <View style={styles.optionContent}>
                      <Text style={styles.optionTitle}>{t('vehicleDetails.licenseRequired')}</Text>
                      <Text style={styles.optionDescription}>
                        {((vehicle as any).min_license_years || 0) > 0 
                          ? t('vehicleDetails.validLicenseMinYears', {
                              years: String((vehicle as any).min_license_years || 0),
                            })
                          : t('vehicleDetails.validLicenseRequired')}
                      </Text>
                    </View>
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Caractéristiques principales */}
          <View style={styles.featuresSection}>
            <Text style={styles.sectionTitle}>{t('vehicleDetails.features')}</Text>
            <View style={styles.featuresContainer}>
              {/* Places */}
              <View style={styles.featureItem}>
                <Ionicons name="people" size={20} color={VEHICLE_COLORS.primary} />
                <View style={styles.featureTextContainer}>
                  <Text style={styles.featureLabel}>{t('vehicleDetails.seats')}</Text>
                  <Text style={styles.featureValue}>{String(vehicle.seats || 0)}</Text>
                </View>
              </View>
              
              {/* Transmission */}
              {vehicle.transmission ? (
                <View style={styles.featureItem}>
                  <Ionicons name="settings" size={20} color={VEHICLE_COLORS.primary} />
                  <View style={styles.featureTextContainer}>
                    <Text style={styles.featureLabel}>{t('vehicleDetails.transmission')}</Text>
                    <Text style={styles.featureValue}>
                      {vehicle.transmission === 'automatic'
                        ? t('vehicleDetails.automatic')
                        : vehicle.transmission === 'manual'
                          ? t('vehicleDetails.manual')
                          : String(vehicle.transmission || '')}
                    </Text>
                  </View>
                </View>
              ) : null}
              
              {/* Carburant */}
              {vehicle.fuel_type ? (
                <View style={styles.featureItem}>
                  <Ionicons name="flash" size={20} color={VEHICLE_COLORS.primary} />
                  <View style={styles.featureTextContainer}>
                    <Text style={styles.featureLabel}>{t('vehicleDetails.fuel')}</Text>
                    <Text style={styles.featureValue}>{String(vehicle.fuel_type)}</Text>
                  </View>
                </View>
              ) : null}
              
              {/* Année */}
              {vehicle.year && vehicle.year > 0 ? (
                <View style={styles.featureItem}>
                  <Ionicons name="calendar" size={20} color={VEHICLE_COLORS.primary} />
                  <View style={styles.featureTextContainer}>
                    <Text style={styles.featureLabel}>{t('vehicleDetails.year')}</Text>
                    <Text style={styles.featureValue}>{String(vehicle.year)}</Text>
                  </View>
                </View>
              ) : null}
              
              {/* Kilométrage */}
              {vehicle.mileage && vehicle.mileage > 0 ? (
                <View style={styles.featureItem}>
                  <Ionicons name="speedometer" size={20} color={VEHICLE_COLORS.primary} />
                  <View style={styles.featureTextContainer}>
                    <Text style={styles.featureLabel}>{t('vehicleDetails.mileage')}</Text>
                    <Text style={styles.featureValue}>
                      {t('vehicleDetails.mileageKm', {
                        count: String(vehicle.mileage.toLocaleString('fr-FR')),
                      })}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          </View>

          {/* Description */}
          {vehicle.description ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('vehicleDetails.description')}</Text>
              <Text style={styles.description}>{sanitizePublicDescription(vehicle.description)}</Text>
            </View>
          ) : null}

          {/* Équipements */}
          {vehicle.features && vehicle.features.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('vehicleDetails.amenities')}</Text>
              <View style={styles.featuresList}>
                {vehicle.features.map((feature, index) => (
                  <View key={index} style={styles.featureTag}>
                    <Ionicons name="checkmark-circle" size={18} color={VEHICLE_COLORS.primary} />
                    <Text style={styles.featureTagText}>{vehicleFeatureLabel(feature, t)}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Règles */}
          {vehicle.rules && vehicle.rules.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('vehicleDetails.rentalRules')}</Text>
              <View style={styles.rulesList}>
                {vehicle.rules.map((rule, index) => (
                  <View key={index} style={styles.ruleItem}>
                    <Ionicons name="information-circle" size={18} color="#64748b" />
                    <Text style={styles.ruleText}>{String(rule || '')}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {(() => {
            const lat = Number(vehicle.location?.latitude);
            const lng = Number(vehicle.location?.longitude);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            const placeLabel =
              formatCardLocationLabel(vehicle.location as any) ||
              vehicle.location?.name ||
              "Côte d'Ivoire";
            return (
              <PropertyMap
                latitude={lat}
                longitude={lng}
                locationName={placeLabel}
                title="Où récupérer le véhicule"
                directionsLabel="S'y rendre"
              />
            );
          })()}

          {/* Politique d'annulation */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('vehicleDetails.cancellationPolicy')}</Text>
            <View style={styles.featureItem}>
              <Ionicons name="document-text-outline" size={20} color={VEHICLE_COLORS.primary} />
              <View style={styles.featureTextContainer}>
                <Text style={styles.featureLabel}>{t('vehicleDetails.cancellationConditions')}</Text>
                <Text style={styles.featureValue}>
                  {getCancellationPolicyText(vehicle.cancellation_policy ?? undefined, 'vehicle', t)}
                </Text>
              </View>
            </View>
          </View>

          {/* Comme la fiche logement : d'autres voitures, puis des logements de la ville.
              Voiture avec chauffeur : elle est ajoutée d'office à la réservation du logement choisi. */}
          {!isOwner ? (
            <>
              <SuggestedVehicles
                vehicleId={vehicle.id}
                locationId={(vehicle as any).location_id ?? null}
                onOpen={(vid) => (navigation as any).push('VehicleDetails', { vehicleId: vid })}
              />
              <SuggestedStays
                locationId={(vehicle as any).location_id ?? null}
                onOpen={(propertyId) =>
                  (navigation as any).navigate(
                    'PropertyDetails',
                    featureFlags.group_payment && (vehicle as any).with_driver === true
                      ? { propertyId, planVehicleId: vehicle.id }
                      : { propertyId },
                  )
                }
              />
            </>
          ) : null}

          {!isOwner ? <ReportLink targetType="vehicle" targetId={vehicle.id} /> : null}
        </View>
      </ScrollView>

      <HostProfileModal
        visible={showHostProfile}
        onClose={() => setShowHostProfile(false)}
        hostId={vehicle.owner?.user_id || vehicle.owner_id || ''}
        reviewsContext="vehicle"
      />

      {/* Boutons d'action - Design moderne */}
      {!isOwner && (
        <View style={styles.footerContainer}>
          <SafeAreaView style={styles.footerSafeArea} edges={['bottom']}>
            <View style={styles.footer}>
              <View style={styles.contactButtonWrapper}>
                <ContactOwnerButton
                  vehicle={vehicle}
                  variant="outline"
                  size="medium"
                />
              </View>
              <Pressable
                style={({ pressed }) => [
                  styles.bookButton,
                  pressed && styles.bookButtonPressed,
                ]}
                onPress={handleBookVehicle}
                android_ripple={{ color: 'rgba(255,255,255,0.25)', borderless: false }}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                accessibilityRole="button"
                accessibilityLabel={t('vehicleDetails.book')}
              >
                <Text style={styles.bookButtonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                  {t('vehicleDetails.book')}
                </Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#fff',
  },
  errorText: {
    fontSize: 18,
    color: '#666',
    marginTop: 16,
    fontWeight: '500',
  },
  headerContainer: {
    backgroundColor: '#fff',
    borderBottomWidth: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    minHeight: 56,
  },
  backButton: {
    zIndex: 10,
  },
  backButtonCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleContainer: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    marginHorizontal: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  headerShareButton: {
    zIndex: 10,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 100,
  },
  imageContainer: {
    width: width,
    height: 280,
    position: 'relative',
    backgroundColor: '#f1f5f9',
  },
  imageScrollView: {
    width: width,
    height: 280,
  },
  galleryNavButton: {
    position: 'absolute',
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 6,
    elevation: 6,
  },
  galleryNavButtonLeft: {
    left: 10,
  },
  galleryNavButtonRight: {
    right: 10,
  },
  mainImage: {
    width: width,
    height: 280,
  },
  imageIndicators: {
    position: 'absolute',
    bottom: 20,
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
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
  },
  activeIndicator: {
    backgroundColor: '#fff',
    width: 24,
  },
  photoCountBadge: {
    position: 'absolute',
    top: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
  },
  photoCountText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  content: {
    padding: 20,
  },
  titleSection: {
    marginBottom: 24,
  },
  titleRow: {
    marginBottom: 16,
  },
  titleContainer: {
    marginBottom: 4,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 6,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 16,
    color: '#64748b',
    fontWeight: '500',
  },
  priceCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  priceLabel: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '500',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  priceValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  price: {
    fontSize: 22,
    fontWeight: '700',
    color: VEHICLE_COLORS.primary,
    letterSpacing: -0.5,
  },
  priceUnit: {
    fontSize: 14,
    color: '#64748b',
    marginLeft: 6,
    fontWeight: '500',
  },
  priceHourly: {
    fontSize: 16,
    color: '#e67e22',
    marginTop: 4,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef3c7',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    gap: 4,
  },
  ratingText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#92400e',
  },
  reviewCountText: {
    fontSize: 11,
    color: '#92400e',
    marginLeft: 2,
  },
  altPricesRow: {
    flexDirection: 'row',
    gap: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  altPriceItem: {
    flex: 1,
  },
  altPriceValue: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 2,
  },
  altPriceLabel: {
    fontSize: 12,
    color: '#64748b',
  },
  depositRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 8,
  },
  depositLabel: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
  },
  depositValue: {
    fontSize: 14,
    color: '#334155',
    fontWeight: '700',
    marginLeft: 'auto',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: 12,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
  },
  discountSection: {
    marginBottom: 24,
    gap: 12,
  },
  discountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    gap: 12,
  },
  discountCardGreen: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  discountCardBlue: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  discountIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  discountContent: {
    flex: 1,
  },
  discountTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  discountDescription: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 18,
  },
  discountText: {
    fontSize: 13,
    color: '#475569',
    flex: 1,
  },
  optionsSection: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 16,
    letterSpacing: -0.3,
  },
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  optionCard: {
    flex: 1,
    minWidth: '30%',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  optionIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  optionContent: {
    flex: 1,
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 4,
  },
  optionDescription: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 16,
  },
  featuresSection: {
    marginBottom: 24,
  },
  featuresContainer: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 12,
  },
  featureTextContainer: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  featureLabel: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: '500',
    flex: 1,
  },
  featureValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'right',
    flex: 1,
  },
  section: {
    marginBottom: 24,
  },
  description: {
    fontSize: 15,
    color: '#475569',
    lineHeight: 24,
  },
  featuresList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  featureTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f0fdf4',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    gap: 6,
  },
  featureTagText: {
    fontSize: 14,
    color: '#166534',
    fontWeight: '500',
  },
  rulesList: {
    gap: 12,
  },
  ruleItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#fff',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12,
  },
  ruleText: {
    flex: 1,
    fontSize: 14,
    color: '#475569',
    lineHeight: 20,
  },
  ownerProfileButton: {
    backgroundColor: '#eff6ff',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#bfdbfe',
    overflow: 'hidden',
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  ownerProfileButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 12,
  },
  ownerProfileIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#dbeafe',
    justifyContent: 'center',
    alignItems: 'center',
  },
  ownerProfileButtonTextContainer: {
    flex: 1,
  },
  ownerProfileButtonTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1e40af',
    marginBottom: 4,
  },
  ownerProfileButtonSubtitle: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '500',
  },
  footerContainer: {
    backgroundColor: '#fff',
    borderTopWidth: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 10,
  },
  footerSafeArea: {
    backgroundColor: '#fff',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'android' ? 14 : 20,
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  contactButtonWrapper: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    justifyContent: 'center',
  },
  bookButton: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    backgroundColor: VEHICLE_COLORS.primary,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 52,
    maxHeight: 52,
    overflow: 'hidden',
    ...(Platform.OS === 'android'
      ? { elevation: 2 }
      : {
          shadowColor: VEHICLE_COLORS.primary,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.2,
          shadowRadius: 8,
        }),
  },
  bookButtonPressed: {
    opacity: 0.92,
  },
  bookButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
    textAlign: 'center',
    maxWidth: '100%',
  },
});

export default VehicleDetailsScreen;
