import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import { useHostProfile } from '../hooks/useHostProfile';
import { useHostReviews } from '../hooks/useHostReviews';
import { getOwnerPublicWebUrl, shareProfileLink } from '../utils/shareListingLink';
import { handleHostProfileBack } from '../utils/profileNavigation';
import { getPropertyCardLocationLabel } from '../utils/locationLabel';
import type { PublicOwnerVehicle } from '../components/PublicOwnerVehiclesList';
import ContactHostButton from '../components/ContactHostButton';
import ContactOwnerButton from '../components/ContactOwnerButton';
import { supabase } from '../services/supabase';

import { useLanguage } from '../contexts/LanguageContext';
import type { RootStackParamList, Property, Vehicle } from '../types';

type HostProfileRouteProp = RouteProp<RootStackParamList, 'HostProfile'>;
type HostProfileNavigationProp = StackNavigationProp<RootStackParamList, 'HostProfile'>;

const HostProfileScreen: React.FC = () => {
  const navigation = useNavigation<HostProfileNavigationProp>();
  const route = useRoute<HostProfileRouteProp>();
  const { t } = useLanguage();
  const {
    hostId,
    propertyOnly,
    showListings,
    listingsTab,
    profileContext = 'host',
    returnFromInternal,
  } = route.params;
  const scrollRef = useRef<ScrollView>(null);
  const listingsSectionY = useRef(0);
  const { hostProfile, loading, error, getHostProfile } = useHostProfile();
  const { reviews, loading: reviewsLoading, getHostReviews } = useHostReviews();
  const [ownerVehicles, setOwnerVehicles] = useState<PublicOwnerVehicle[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [monthlyListings, setMonthlyListings] = useState<
    Array<{
      id: string;
      title: string;
      location?: string | null;
      monthly_rent_price: number;
      images?: string[] | null;
    }>
  >([]);
  const [hotels, setHotels] = useState<
    Array<{
      id: string;
      title: string;
      address?: string | null;
      star_rating?: number | null;
      images?: string[] | null;
    }>
  >([]);
  const properties = hostProfile?.properties ?? [];
  const propertyCount = hostProfile?.total_properties ?? properties.length;
  const vehicleCount = ownerVehicles.length;
  const monthlyCount = monthlyListings.length;
  const hotelCount = hotels.length;
  const isVehicleContext = profileContext === 'vehicle' || listingsTab === 'vehicles';
  const listingsCount = propertyCount + vehicleCount + monthlyCount + hotelCount;
  const hasListings = listingsCount > 0;
  const hasReviews = (hostProfile?.total_reviews ?? 0) > 0;
  const hasRating = (hostProfile?.average_rating ?? 0) > 0;
  const hasAnyStat = hasListings || hasReviews || hasRating;

  const roleLabel = isVehicleContext ? t('hostProfile.owner') : t('hostProfile.host');
  const contactTitle = isVehicleContext ? t('hostProfile.contactOwner') : t('hostProfile.contactHost');
  const screenTitle = isVehicleContext ? t('hostProfile.ownerTitle') : t('hostProfile.hostTitle');
  const hostDisplayName =
    `${hostProfile?.first_name || ''} ${hostProfile?.last_name || ''}`.trim() || roleLabel;

  const contactProperty = useMemo((): Property | null => {
    const p = properties[0];
    if (!p || !hostId) return null;
    return {
      id: p.id,
      title: p.title,
      host_id: hostId,
      description: null,
      price_per_night: p.price_per_night ?? 0,
      images: p.images ?? [],
      created_at: '',
      updated_at: '',
    } as Property;
  }, [properties, hostId]);

  const contactVehicle = useMemo((): Vehicle | null => {
    const v = ownerVehicles[0];
    if (!v || !hostId) return null;
    return {
      id: v.id,
      title: v.title ?? t('hostProfile.vehicles'),
      owner_id: hostId,
      price_per_day: v.price_per_day ?? 0,
      images: v.images ?? [],
    } as Vehicle;
  }, [ownerVehicles, hostId, t]);

  const handleBack = useCallback(() => {
    handleHostProfileBack(navigation, { returnFromInternal });
  }, [navigation, returnFromInternal]);

  const scrollToListings = useCallback(() => {
    if (listingsSectionY.current > 0) {
      scrollRef.current?.scrollTo({ y: listingsSectionY.current, animated: true });
    }
  }, []);

  useEffect(() => {
    if (hostId) {
      getHostProfile(hostId);
      getHostReviews(hostId, { propertyOnly: propertyOnly === true });
    }
  }, [hostId, propertyOnly, getHostProfile, getHostReviews]);

  useEffect(() => {
    if (!hostId) {
      setOwnerVehicles([]);
      setMonthlyListings([]);
      setHotels([]);
      return;
    }
    setVehiclesLoading(true);
    Promise.all([
      supabase
        .from('vehicles')
        .select('id, title, brand, model, price_per_day, images')
        .eq('owner_id', hostId)
        .eq('is_active', true)
        .eq('is_approved', true)
        .order('created_at', { ascending: false }),
      supabase
        .from('monthly_rental_listings')
        .select('id, title, location, monthly_rent_price, images')
        .eq('owner_id', hostId)
        .eq('status', 'approved')
        .order('updated_at', { ascending: false }),
      supabase
        .from('hotel_establishments')
        .select('id, title, address, star_rating, images')
        .eq('host_id', hostId)
        .eq('status', 'active')
        .eq('hidden_by_admin', false)
        .order('created_at', { ascending: false }),
    ])
      .then(([vehiclesRes, monthlyRes, hotelsRes]) => {
        setOwnerVehicles((vehiclesRes.data as PublicOwnerVehicle[]) || []);
        setMonthlyListings((monthlyRes.data as any[]) || []);
        setHotels((hotelsRes.data as any[]) || []);
      })
      .finally(() => setVehiclesLoading(false));
  }, [hostId]);

  useEffect(() => {
    if (showListings && !loading && hasListings) {
      const timer = setTimeout(scrollToListings, 300);
      return () => clearTimeout(timer);
    }
  }, [showListings, loading, hasListings, scrollToListings]);

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('fr-FR', {
      year: 'numeric',
      month: 'long',
    });
  };

  const handleShareProfile = useCallback(() => {
    if (!hostId || !hostProfile) return;
    const name =
      `${hostProfile.first_name || ''} ${hostProfile.last_name || ''}`.trim() ||
      (isVehicleContext ? t('hostProfile.owner') : t('hostProfile.host'));
    shareProfileLink({
      url: getOwnerPublicWebUrl(hostId, {
        type: isVehicleContext ? 'vehicle' : 'host',
        name,
      }),
      name,
      type: isVehicleContext ? 'vehicle' : 'host',
    });
  }, [hostId, hostProfile, isVehicleContext, t]);

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#2E7D32" />
          <Text style={styles.loadingText}>{t('hostProfile.loading')}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error || !hostProfile) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContainer}>
          <Ionicons name="person-outline" size={64} color="#ccc" />
          <Text style={styles.errorTitle}>{t('hostProfile.unavailable')}</Text>
          <Text style={styles.errorMessage}>
            {error || t('hostProfile.loadError')}
          </Text>
          <TouchableOpacity
            style={styles.backButton}
            onPress={handleBack}
          >
            <Text style={styles.backButtonText}>{t('common.back')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const firstName = hostProfile.first_name || roleLabel;
  const sinceLabel = hostProfile.created_at
    ? t('hostProfile.since', { date: formatDate(hostProfile.created_at) })
    : null;
  const roleTitle = roleLabel.charAt(0).toUpperCase() + roleLabel.slice(1);
  const placeLabel = [hostProfile.city, hostProfile.country].filter(Boolean).join(', ');
  const ratingLabel = hasRating
    ? Number(hostProfile.average_rating).toFixed(1).replace('.', ',')
    : null;

  const ListingCard = ({
    cover,
    title,
    meta,
    price,
    onPress,
    icon,
  }: {
    cover?: string | null;
    title: string;
    meta?: string | null;
    price?: string | null;
    onPress: () => void;
    icon: React.ComponentProps<typeof Ionicons>['name'];
  }) => (
    <TouchableOpacity style={styles.listingCard} onPress={onPress} activeOpacity={0.85}>
      {cover ? (
        <Image source={{ uri: cover }} style={styles.listingPhoto} resizeMode="cover" />
      ) : (
        <View style={[styles.listingPhoto, styles.listingPhotoEmpty]}>
          <Ionicons name={icon} size={26} color="#94a3b8" />
        </View>
      )}
      <Text style={styles.listingTitle} numberOfLines={1}>{title}</Text>
      {meta ? <Text style={styles.listingMeta} numberOfLines={1}>{meta}</Text> : null}
      {price ? <Text style={styles.listingPrice} numberOfLines={1}>{price}</Text> : null}
    </TouchableOpacity>
  );

  const Shelf = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <View style={styles.shelf}>
      <Text style={[styles.sectionTitle, styles.shelfTitle]}>{title}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.shelfRow}
      >
        {children}
      </ScrollView>
    </View>
  );

  const fcfa = (n?: number | null) => (n && n > 0 ? `${n.toLocaleString('fr-FR')} FCFA` : null);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.headerIconBtn} onPress={handleBack} accessibilityLabel={t('common.back')}>
          <Ionicons name="arrow-back" size={22} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{screenTitle}</Text>
        <TouchableOpacity style={styles.headerIconBtn} onPress={handleShareProfile} accessibilityLabel="Partager">
          <Ionicons name="share-outline" size={21} color="#0f172a" />
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Identité */}
        <View style={styles.identity}>
          {hostProfile.avatar_url ? (
            <Image source={{ uri: hostProfile.avatar_url }} style={styles.avatar} resizeMode="cover" />
          ) : (
            <View style={[styles.avatar, styles.avatarPlaceholder]}>
              <Text style={styles.avatarInitials}>
                {(hostProfile.first_name?.[0] || 'A').toUpperCase()}
                {(hostProfile.last_name?.[0] || '').toUpperCase()}
              </Text>
            </View>
          )}
          <View style={styles.identityText}>
            <Text style={styles.hostName} numberOfLines={2}>{hostDisplayName}</Text>
            <Text style={styles.identityMeta} numberOfLines={2}>
              {[roleTitle, sinceLabel].filter(Boolean).join(' ')}
            </Text>
            {placeLabel ? <Text style={styles.identityMeta} numberOfLines={1}>{placeLabel}</Text> : null}
          </View>
        </View>

        {hostProfile.identity_verified ? (
          <View style={styles.verifiedRow}>
            <Ionicons name="shield-checkmark-outline" size={16} color="#2E7D32" />
            <Text style={styles.verifiedText}>{t('profile.identityVerified')}</Text>
          </View>
        ) : null}

        {/* Chiffres clés, sur une ligne */}
        {hasAnyStat ? (
          <View style={styles.facts}>
            {hasListings ? (
              <TouchableOpacity style={styles.fact} onPress={scrollToListings} activeOpacity={0.7}>
                <Text style={styles.factValue}>{vehiclesLoading ? '–' : listingsCount}</Text>
                <Text style={styles.factLabel}>{t('hostProfile.listings')}</Text>
              </TouchableOpacity>
            ) : null}
            {ratingLabel ? (
              <View style={[styles.fact, styles.factDivider]}>
                <View style={styles.factValueRow}>
                  <Text style={styles.factValue}>{ratingLabel}</Text>
                  <Ionicons name="star" size={13} color="#0f172a" style={{ marginLeft: 3 }} />
                </View>
                <Text style={styles.factLabel}>{t('hostProfile.ratingOutOf5')}</Text>
              </View>
            ) : null}
            {hasReviews ? (
              <View style={[styles.fact, styles.factDivider]}>
                <Text style={styles.factValue}>{hostProfile.total_reviews}</Text>
                <Text style={styles.factLabel}>{t('hostProfile.reviews')}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {hostProfile.bio ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('hostProfile.about')}</Text>
            <Text style={styles.bioText}>{hostProfile.bio}</Text>
          </View>
        ) : null}

        {/* Annonces : cartes photo défilantes, comme l'accueil */}
        {hasListings ? (
          <View
            onLayout={(e) => {
              listingsSectionY.current = e.nativeEvent.layout.y;
            }}
          >
            {properties.length > 0 ? (
              <Shelf title={t('hostProfile.furnishedResidences')}>
                {properties.map((p: any) => (
                  <ListingCard
                    key={p.id}
                    icon="home-outline"
                    cover={
                      (p.property_photos?.find((x: any) => x.is_main) ?? p.property_photos?.[0])?.url ??
                      p.images?.[0]
                    }
                    title={p.title}
                    meta={getPropertyCardLocationLabel(p)}
                    price={fcfa(p.price_per_night) ? `${fcfa(p.price_per_night)} / nuit` : null}
                    onPress={() => navigation.navigate('PropertyDetails', { propertyId: p.id })}
                  />
                ))}
              </Shelf>
            ) : null}

            {ownerVehicles.length > 0 ? (
              <Shelf title={t('hostProfile.vehicles')}>
                {ownerVehicles.map((v) => (
                  <ListingCard
                    key={v.id}
                    icon="car-outline"
                    cover={v.images?.[0]}
                    title={v.title || [v.brand, v.model].filter(Boolean).join(' ')}
                    meta={[v.brand, v.model].filter(Boolean).join(' ') || null}
                    price={fcfa(v.price_per_day) ? `${fcfa(v.price_per_day)} / jour` : null}
                    onPress={() => navigation.navigate('VehicleDetails', { vehicleId: v.id })}
                  />
                ))}
              </Shelf>
            ) : null}

            {monthlyListings.length > 0 ? (
              <Shelf title={t('hostProfile.monthly')}>
                {monthlyListings.map((l) => (
                  <ListingCard
                    key={l.id}
                    icon="key-outline"
                    cover={l.images?.[0]}
                    title={l.title}
                    meta={l.location}
                    price={fcfa(l.monthly_rent_price) ? `${fcfa(l.monthly_rent_price)} / mois` : null}
                    onPress={() => navigation.navigate('MonthlyRentalListingDetail', { listingId: l.id })}
                  />
                ))}
              </Shelf>
            ) : null}

            {hotels.length > 0 ? (
              <Shelf title={t('hostProfile.hotels')}>
                {hotels.map((h) => (
                  <ListingCard
                    key={h.id}
                    icon="business-outline"
                    cover={h.images?.[0]}
                    title={h.title}
                    meta={[h.address, h.star_rating ? `${h.star_rating}★` : null].filter(Boolean).join(' · ') || null}
                    onPress={() => navigation.navigate('HotelEstablishmentDetail', { establishmentId: h.id })}
                  />
                ))}
              </Shelf>
            ) : null}
          </View>
        ) : null}

        {reviews.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              {t('hostProfile.reviewsReceived', { count: String(reviews.length) })}
            </Text>
            {reviewsLoading ? (
              <ActivityIndicator size="small" color="#94a3b8" style={{ marginVertical: 12 }} />
            ) : (
              <>
                {reviews.slice(0, 3).map((review, i) => (
                  <View key={review.id} style={[styles.review, i > 0 && styles.reviewSeparated]}>
                    <View style={styles.reviewHeader}>
                      <View style={styles.reviewerAvatar}>
                        <Text style={styles.reviewerInitial}>
                          {(review.reviewer_name?.charAt(0) || 'U').toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.reviewerName}>{review.reviewer_name || t('hostProfile.anonymous')}</Text>
                        <Text style={styles.reviewDate}>{formatDate(review.created_at)}</Text>
                      </View>
                      <View style={styles.reviewStars}>
                        <Ionicons name="star" size={12} color="#0f172a" />
                        <Text style={styles.reviewRating}>{review.rating}</Text>
                      </View>
                    </View>
                    {review.comment ? <Text style={styles.reviewComment}>{review.comment}</Text> : null}
                    <Text style={styles.reviewProperty} numberOfLines={1}>
                      {review.property_title || t('reviews.property')}
                    </Text>
                  </View>
                ))}
                {reviews.length > 3 ? (
                  <Text style={styles.moreReviews}>
                    {t('hostProfile.moreReviews', { count: String(reviews.length - 3) })}
                  </Text>
                ) : null}
              </>
            )}
          </View>
        ) : null}

        {/* Contact */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{contactTitle}</Text>
          <Text style={styles.contactHint}>
            {t('hostProfile.contactHint', { name: firstName })}
          </Text>
          {isVehicleContext && contactVehicle ? (
            <ContactOwnerButton
              vehicle={contactVehicle}
              variant="primary"
              size="large"
              style={styles.contactCta}
              openInStack
            />
          ) : null}
          {!isVehicleContext && contactProperty ? (
            <ContactHostButton
              property={contactProperty}
              variant="primary"
              size="large"
              style={styles.contactCta}
              openInStack
            />
          ) : null}
          {hostProfile.email || hostProfile.phone ? (
            <View style={styles.contactLinks}>
              {hostProfile.email ? (
                <TouchableOpacity style={styles.contactLink} onPress={() => Linking.openURL(`mailto:${hostProfile.email}`)}>
                  <Ionicons name="mail-outline" size={17} color="#0f172a" />
                  <Text style={styles.contactLinkText}>{t('hostProfile.email')}</Text>
                </TouchableOpacity>
              ) : null}
              {hostProfile.phone ? (
                <TouchableOpacity style={styles.contactLink} onPress={() => Linking.openURL(`tel:${hostProfile.phone}`)}>
                  <Ionicons name="call-outline" size={17} color="#0f172a" />
                  <Text style={styles.contactLinkText}>{t('hostProfile.phone')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const ACCENT = '#2E7D32';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e5e7eb';

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
  loadingText: { marginTop: 12, fontSize: 15, color: MUTED },
  errorTitle: { fontSize: 18, fontWeight: '700', color: INK, marginTop: 16, marginBottom: 8 },
  errorMessage: { fontSize: 15, color: MUTED, textAlign: 'center', marginBottom: 20 },
  backButton: { backgroundColor: ACCENT, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10 },
  backButtonText: { color: '#fff', fontSize: 15, fontWeight: '600' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
  },
  headerIconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '600', color: INK },

  scrollView: { flex: 1 },
  scrollContent: { paddingBottom: 40 },

  identity: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 24 },
  avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#f1f5f9' },
  avatarPlaceholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#e8f2ea' },
  avatarInitials: { fontSize: 26, fontWeight: '700', color: ACCENT },
  identityText: { flex: 1, marginLeft: 16 },
  hostName: { fontSize: 24, fontWeight: '700', color: INK, letterSpacing: -0.3 },
  identityMeta: { fontSize: 14, color: MUTED, marginTop: 3 },

  verifiedRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, marginTop: 16, gap: 8 },
  verifiedText: { fontSize: 14, color: INK },

  facts: {
    flexDirection: 'row',
    marginHorizontal: 20,
    marginTop: 20,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: LINE,
  },
  fact: { flex: 1, alignItems: 'flex-start', paddingHorizontal: 12 },
  factDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: LINE },
  factValueRow: { flexDirection: 'row', alignItems: 'center' },
  factValue: { fontSize: 18, fontWeight: '700', color: INK },
  factLabel: { fontSize: 12, color: MUTED, marginTop: 2 },

  section: { paddingHorizontal: 20, paddingTop: 28 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: INK, marginBottom: 10 },
  bioText: { fontSize: 15, lineHeight: 22, color: '#334155' },

  shelf: { paddingTop: 28 },
  shelfTitle: { paddingHorizontal: 20 },
  shelfRow: { paddingHorizontal: 20, gap: 14 },
  listingCard: { width: 210 },
  listingPhoto: { width: 210, height: 150, borderRadius: 12, backgroundColor: '#f1f5f9' },
  listingPhotoEmpty: { alignItems: 'center', justifyContent: 'center' },
  listingTitle: { fontSize: 15, fontWeight: '600', color: INK, marginTop: 8 },
  listingMeta: { fontSize: 13, color: MUTED, marginTop: 2 },
  listingPrice: { fontSize: 14, fontWeight: '600', color: INK, marginTop: 4 },

  review: { paddingVertical: 14 },
  reviewSeparated: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: LINE },
  reviewHeader: { flexDirection: 'row', alignItems: 'center' },
  reviewerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  reviewerInitial: { fontSize: 15, fontWeight: '700', color: '#475569' },
  reviewerName: { fontSize: 15, fontWeight: '600', color: INK },
  reviewDate: { fontSize: 12, color: MUTED, marginTop: 1 },
  reviewStars: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  reviewRating: { fontSize: 13, fontWeight: '600', color: INK },
  reviewComment: { fontSize: 15, lineHeight: 22, color: '#334155', marginTop: 10 },
  reviewProperty: { fontSize: 13, color: MUTED, marginTop: 6 },
  moreReviews: { fontSize: 14, color: MUTED, marginTop: 4 },

  contactHint: { fontSize: 15, color: MUTED, lineHeight: 21, marginBottom: 14 },
  contactCta: { backgroundColor: ACCENT, borderRadius: 10, width: '100%' },
  contactLinks: { flexDirection: 'row', gap: 24, marginTop: 16 },
  contactLink: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  contactLinkText: { fontSize: 15, color: INK, textDecorationLine: 'underline' },
});

export default HostProfileScreen;
