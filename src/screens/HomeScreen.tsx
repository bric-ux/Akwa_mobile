import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, ActivityIndicator, ScrollView, NativeSyntheticEvent, NativeScrollEvent, Linking, ImageBackground, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useExploreCityHome, ExploreCitySection } from '../hooks/useExploreCityHome';
import { Property } from '../types';
import PropertyCard from '../components/PropertyCard';
import { Header } from '../components/Header';
import { HeroSection } from '../components/HeroSection';
import { InfoBanner } from '../components/InfoBanner';
import DraftResumeBubble from '../components/DraftResumeBubble';
import ImageCarousel from '../components/ImageCarousel';
import HomeCategoryPills from '../components/home/HomeCategoryPills';
import HomeStayTypeShelves from '../components/home/HomeStayTypeShelves';
import HomeGameCard from '../components/game/HomeGameCard';
import HomeGroupPlanBanner from '../components/home/HomeGroupPlanBanner';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import MatchPredictionBanner from '../components/MatchPredictionBanner';
import TeddyExploreFab from '../components/TeddyExploreFab';
import { useLanguage } from '../contexts/LanguageContext';
import { useNetwork } from '../contexts/NetworkContext';
import LoadErrorCard from '../components/LoadErrorCard';
import type { LoadFailureKind } from '../utils/loadError';
import { HOME_EXPLORE_HORIZONTAL_GUTTER } from '../constants/homeExploreLayout';
import { EXPLORE_SHELF_CARD_WIDTH } from '../constants/exploreShelfCard';
import { VEHICLE_COLORS } from '../constants/colors';
import { runAfterInteractions } from '../utils/runAfterInteractions';
import { TAB_BAR_SPACE, TAB_BAR_SPACE_STYLE } from '../navigation/floatingTabBar';
import { onTabScroll } from '../navigation/tabBarScroll';
import { rememberPropertySeed } from '../lib/propertySeed';

/** Titres explore + première carte : alignés sur le carrousel « trésors CI » */
const EXPLORE_GUTTER = HOME_EXPLORE_HORIZONTAL_GUTTER;

const KEYBOX_WHATSAPP_URL =
  'https://wa.me/33667672022?text=' +
  encodeURIComponent(
    "Bonjour, je suis propriétaire d'une résidence meublée et je souhaite des informations sur l'installation de boîtes à clés AkwaHome.",
  );

/** Largeur portrait des cartes carrousel (format ExploreShelf). */
const EXPLORE_CARD_WIDTH = EXPLORE_SHELF_CARD_WIDTH;

// Données du carrousel en dehors du composant pour éviter re-création à chaque rendu
const CAROUSEL_IMAGE_DEFS = [
  { id: '1', source: require('../../assets/images/pont.jpg'), titleKey: 'home.carousel.pont.title', descKey: 'home.carousel.pont.desc', weatherCity: 'Abidjan' },
  { id: '2', source: require('../../assets/images/basilique-yamoussoukro.jpg'), titleKey: 'home.carousel.basilique.title', descKey: 'home.carousel.basilique.desc', weatherCity: 'Yamoussoukro' },
  { id: '3', source: require('../../assets/images/elephants.jpg'), titleKey: 'home.carousel.comoe.title', descKey: 'home.carousel.comoe.desc', weatherCity: 'Korhogo' },
  { id: '4', source: require('../../assets/images/culture.jpg'), titleKey: 'home.carousel.masks.title', descKey: 'home.carousel.masks.desc', weatherCity: 'Bouaké' },
  { id: '5', source: require('../../assets/images/abidjan.jpg'), titleKey: 'home.carousel.abidjan.title', descKey: 'home.carousel.abidjan.desc', weatherCity: 'Abidjan' },
  { id: '6', source: require('../../assets/images/plages-assinie.jpg'), titleKey: 'home.carousel.assinie.title', descKey: 'home.carousel.assinie.desc', weatherCity: 'Grand-Bassam' },
] as const;

/** Mince marge sous les deux encarts, au-dessus du menu du bas. */
const BOTTOM_NAV_GAP = 16;

const HomeScreen: React.FC = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { t } = useLanguage();
  const { isOffline } = useNetwork();
  const bottomServiceCardSize =
    (windowWidth - HOME_EXPLORE_HORIZONTAL_GUTTER * 2 - 12) / 2;
  const {
    layoutSections: exploreSections,
    loading: exploreLoading,
    error: exploreError,
    refreshExploreCityHome,
  } = useExploreCityHome();

  const [refreshing, setRefreshing] = useState(false);
  const [homeShelfRefreshKey, setHomeShelfRefreshKey] = useState(0);
  const lastScrollY = useRef(0);
  const [teddyFabVisibleFromScroll, setTeddyFabVisibleFromScroll] = useState(true);
  const teddyFabVisibleRef = useRef(true);
  const [carouselBannerVisible, setCarouselBannerVisible] = useState(true);
  const carouselBannerVisibleRef = useRef(true);
  const [showDeferredHeaderContent, setShowDeferredHeaderContent] = useState(false);
  const { flags: featureFlags } = useFeatureFlags();
  const groupPaymentEnabled = !!featureFlags.group_payment;

  useEffect(() => {
    const task = runAfterInteractions(() => {
      setShowDeferredHeaderContent(true);
    });
    return () => {
      task.cancel();
    };
  }, []);

  const setFabVisibleIfNeeded = useCallback((next: boolean) => {
    if (teddyFabVisibleRef.current === next) return;
    teddyFabVisibleRef.current = next;
    setTeddyFabVisibleFromScroll(next);
  }, []);

  const setCarouselBannerVisibleIfNeeded = useCallback((next: boolean) => {
    if (carouselBannerVisibleRef.current === next) return;
    carouselBannerVisibleRef.current = next;
    setCarouselBannerVisible(next);
  }, []);

  const onExploreScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const prev = lastScrollY.current;
    if (y < 120) {
      setFabVisibleIfNeeded(true);
      setCarouselBannerVisibleIfNeeded(true);
    } else if (y > prev + 8) {
      setFabVisibleIfNeeded(false);
      setCarouselBannerVisibleIfNeeded(false);
    } else if (y < prev - 8) {
      setFabVisibleIfNeeded(true);
      setCarouselBannerVisibleIfNeeded(true);
    }
    lastScrollY.current = y;
    onTabScroll(e);
  }, [setFabVisibleIfNeeded, setCarouselBannerVisibleIfNeeded]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setHomeShelfRefreshKey((k) => k + 1);
      await refreshExploreCityHome();
    } finally {
      setRefreshing(false);
    }
  }, [refreshExploreCityHome]);

  const handlePropertyPress = useCallback((property: Property) => {
    rememberPropertySeed(property);
    navigation.navigate('PropertyDetails', { propertyId: property.id });
  }, [navigation]);

  const handleSearchPress = useCallback(() => {
    (navigation as any).navigate('Search');
  }, [navigation]);

  const navigateSearchCity = useCallback(
    (cityName: string) => {
      (navigation as any).navigate('Search', { destination: cityName });
    },
    [navigation],
  );

  const openKeyboxWhatsApp = useCallback(() => {
    Linking.openURL(KEYBOX_WHATSAPP_URL).catch(() => {});
  }, []);

  const renderExplorePropertyRow = useCallback(
    (properties: Property[]) => {
      return (
        <ScrollView
          horizontal
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.exploreRowContent}
        >
          {properties.map((p) => (
            <View key={p.id} style={[styles.exploreCardWrap, { width: EXPLORE_CARD_WIDTH }]}>
              <PropertyCard
                property={p}
                onPress={handlePropertyPress}
                variant="list"
                horizontalShelf
              />
            </View>
          ))}
        </ScrollView>
      );
    },
    [handlePropertyPress],
  );

  const renderExploreSection = useCallback(
    ({ item }: { item: ExploreCitySection }) => {
      if (item.kind === 'large') {
        const g = item.group;
        const count = g.totalCount;
        const subtitle = t(count > 1 ? 'home.housingAvailable_other' : 'home.housingAvailable_one').replace(
          '{count}',
          String(count),
        );
        return (
          <View style={styles.exploreSection}>
            <View style={styles.exploreSectionHeader}>
              <View style={styles.exploreSectionTitles}>
                <Text style={styles.exploreCityTitle}>{g.cityName}</Text>
                <Text style={styles.exploreCitySubtitle}>{subtitle}</Text>
              </View>
              <TouchableOpacity
                style={styles.exploreVoirTout}
                onPress={() => navigateSearchCity(g.cityName)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.exploreVoirToutText}>{t('common.seeAll')}</Text>
                <Ionicons name="chevron-forward" size={16} color="#475569" />
              </TouchableOpacity>
            </View>
            {renderExplorePropertyRow(g.properties)}
          </View>
        );
      }

      const chunk = item.groups;
      const clusterTotal = chunk.reduce((sum, cg) => sum + cg.totalCount, 0);
      const names = chunk.map((cg) => cg.cityName);
      const title = names[0] ?? '';
      const extra = names.slice(1).join(' · ');
      const subtitle = t(
        clusterTotal > 1 ? 'home.housingAvailable_other' : 'home.housingAvailable_one',
      ).replace('{count}', String(clusterTotal));
      const flat = chunk.flatMap((cg) => cg.properties);

      return (
        <View style={styles.exploreSection}>
          <View style={styles.exploreSectionHeader}>
            <View style={styles.exploreSectionTitles}>
              <Text style={styles.exploreCityTitle} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.exploreCitySubtitle} numberOfLines={1}>
                {extra ? `${subtitle} · ${extra}` : subtitle}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.exploreVoirTout}
              onPress={() => (navigation as any).navigate('Search')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.exploreVoirToutText}>{t('common.seeMore')}</Text>
              <Ionicons name="chevron-forward" size={16} color="#475569" />
            </TouchableOpacity>
          </View>
          {renderExplorePropertyRow(flat)}
        </View>
      );
    },
    [navigateSearchCity, navigation, renderExplorePropertyRow, t],
  );

  const exploreFailureKind: LoadFailureKind | null = exploreError
    ? isOffline
      ? 'offline'
      : 'network'
    : null;

  const exploreErrorCard = useMemo(() => {
    if (!exploreFailureKind) return null;
    const title = isOffline ? t('home.exploreLoadErrorOffline') : t('home.exploreLoadError');
    const message = isOffline ? t('common.offlineHint') : t('common.checkConnection');
    return (
      <LoadErrorCard
        kind={exploreFailureKind}
        title={title}
        message={message}
        retryLabel={t('common.retry')}
        onRetry={() => void refreshExploreCityHome()}
        compact
      />
    );
  }, [exploreFailureKind, isOffline, t, refreshExploreCityHome]);

  const carouselImages = useMemo(
    () =>
      CAROUSEL_IMAGE_DEFS.map((item) => ({
        id: item.id,
        source: item.source,
        title: t(item.titleKey),
        description: t(item.descKey),
        weatherCity: item.weatherCity,
      })),
    [t],
  );

  const listHeader = useMemo(() => (
    <>
      <ImageCarousel
        variant="hero"
        title={t('home.findYour')}
        subtitle={t('home.perfectStay')}
        images={carouselImages}
        overlay={<HeroSection placement="overlay" onSearchPress={handleSearchPress} />}
      />
      <HomeCategoryPills refreshKey={homeShelfRefreshKey} />

      <View style={styles.section}>
        <View style={styles.exploreIntroHeader}>
          <Text style={styles.sectionTitle}>{t('home.residences')}</Text>
        </View>
        {exploreErrorCard}
      </View>
    </>
  ), [handleSearchPress, exploreErrorCard, homeShelfRefreshKey, carouselImages, t]);

  const listFooter = useMemo(
    () => (
      <>
        {/* AkwaHome Game : défis du jour, une nuit offerte chaque mois */}
        <HomeGameCard />

        {/* Payer à plusieurs / Le Plan : la fonctionnalité qui nous distingue */}
        {groupPaymentEnabled ? <HomeGroupPlanBanner onPress={() => (navigation as any).navigate('PlanBuilder')} /> : null}

        {showDeferredHeaderContent ? (
          <>
            <MatchPredictionBanner />
          </>
        ) : null}

        <HomeStayTypeShelves mode="hotel" refreshKey={homeShelfRefreshKey} />
        <HomeStayTypeShelves mode="monthly" refreshKey={homeShelfRefreshKey} />

        {/* Location de véhicules — même largeur que la grille 2 services */}
        <View style={styles.vehiclesPromoSection}>
          <Text style={styles.vehiclesPromoSectionTitle}>{t('home.vehiclesPromo')}</Text>
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={() => (navigation as any).navigate('VehicleSpace', { screen: 'VehiclesTab' })}
            style={[
              styles.vehiclesPromoCard,
              { width: windowWidth - HOME_EXPLORE_HORIZONTAL_GUTTER * 2 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={t('home.vehiclesPromo')}
          >
            <ImageBackground
              source={require('../../assets/images/vehicles-suv.jpg')}
              style={styles.vehiclesPromoBgImage}
              resizeMode="cover"
            >
              <View style={styles.vehiclesPromoScrim} />
              <View style={styles.vehiclesPromoScrimBottom} />
              <View style={styles.vehiclesPromoContent}>
                <Text style={styles.vehiclesPromoEyebrow}>{t('home.vehiclesPromo')}</Text>
                <Text style={styles.vehiclesPromoTitle}>
                  {t('home.vehiclesPromoTitle')}
                </Text>
                <Text style={styles.vehiclesPromoDescription}>
                  {t('home.vehiclesPromoDesc')}
                </Text>
                <View style={styles.vehiclesPromoButton}>
                  <Text style={styles.vehiclesPromoButtonText}>{t('home.vehiclesPromoCta')}</Text>
                  <Ionicons name="arrow-forward" size={16} color="#fff" />
                </View>
              </View>
            </ImageBackground>
          </TouchableOpacity>
        </View>

        {/* Services propriétaires — deux encarts carrés */}
        <View style={styles.ownerServicesSection}>
          <Text style={styles.ownerServicesTitle}>{t('home.ownerServices')}</Text>
          <Text style={styles.ownerServicesSubtitle}>{t('home.ownerServicesMobileDesc')}</Text>

          <View style={styles.ownerServicesGrid}>
            <TouchableOpacity
              style={[styles.ownerServiceSquare, { width: bottomServiceCardSize, height: bottomServiceCardSize }]}
              onPress={() => navigation.navigate('Conciergerie' as never)}
              activeOpacity={0.9}
              accessibilityRole="button"
              accessibilityLabel={t('home.conciergeA11y')}
            >
              <ImageBackground
                source={require('../../assets/images/conciergerie.png')}
                style={styles.ownerServiceSquareBg}
                resizeMode="cover"
              >
                <View style={styles.ownerServiceSquareContent}>
                  <Text style={styles.ownerServiceSquareLabel}>{t('header.concierge')}</Text>
                  <Text style={styles.ownerServiceSquareTitle}>{t('home.rentalManagement')}</Text>
                  <Text style={styles.ownerServiceSquareDesc}>
                    {t('home.conciergeDesc')}
                  </Text>
                  <View style={styles.ownerServiceSquareCta}>
                    <Text style={styles.ownerServiceSquareCtaText}>{t('common.discover')}</Text>
                    <Ionicons name="arrow-forward" size={14} color="#fff" />
                  </View>
                </View>
              </ImageBackground>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.ownerServiceSquare, { width: bottomServiceCardSize, height: bottomServiceCardSize }]}
              onPress={openKeyboxWhatsApp}
              activeOpacity={0.9}
              accessibilityRole="link"
              accessibilityLabel={t('home.keyBoxesA11y')}
            >
              <ImageBackground
                source={require('../../assets/images/keybox-wall.jpg')}
                style={styles.ownerServiceSquareBg}
                resizeMode="cover"
              >
                <View style={styles.ownerServiceSquareContent}>
                  <Text style={styles.ownerServiceSquareLabel}>{t('home.ownersLabel')}</Text>
                  <Text style={styles.ownerServiceSquareTitle}>{t('home.keyBoxes')}</Text>
                  <Text style={styles.ownerServiceSquareDesc}>
                    {t('home.keyBoxesDesc')}
                  </Text>
                  <View style={styles.ownerServiceSquareWaBtn}>
                    <Ionicons name="logo-whatsapp" size={16} color="#fff" />
                    <Text style={styles.ownerServiceSquareWaBtnText}>WhatsApp</Text>
                  </View>
                </View>
              </ImageBackground>
            </TouchableOpacity>
          </View>
        </View>
      </>
    ),
    [navigation, openKeyboxWhatsApp, bottomServiceCardSize, windowWidth, homeShelfRefreshKey, t, showDeferredHeaderContent, groupPaymentEnabled, handleSearchPress],
  );
  const scrollContentStyle = useMemo(
    () => [styles.scrollContent, { paddingBottom: BOTTOM_NAV_GAP }],
    []
  );

  const exploreKeyExtractor = useCallback((item: ExploreCitySection) => {
    if (item.kind === 'large') return `city-${item.group.citySlug}`;
    const slugs = [...item.groups.map((g) => g.citySlug)].sort().join('-');
    return `pair-${slugs}`;
  }, []);
  const emptyMessageShort = t('property.noProperties');
  const listLoadingEmpty = exploreLoading && exploreSections.length === 0;
  const listEmptyComponent = useMemo(() => {
    if (listLoadingEmpty) {
      return (
        <View style={styles.warmupContainer}>
          <View style={styles.warmupRow}>
            <View style={styles.warmupCard} />
            <View style={styles.warmupCard} />
            <View style={styles.warmupCard} />
          </View>
        </View>
      );
    }
    if (exploreFailureKind && exploreSections.length === 0) {
      return (
        <LoadErrorCard
          kind={exploreFailureKind}
          title={isOffline ? t('home.exploreLoadErrorOffline') : t('home.exploreLoadError')}
          message={isOffline ? t('common.offlineHint') : t('common.checkConnection')}
          retryLabel={t('common.retry')}
          onRetry={() => void refreshExploreCityHome()}
        />
      );
    }
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptyTitle}>{emptyMessageShort}</Text>
        <Text style={styles.emptySubtitle}>{t('property.noPropertiesDesc')}</Text>
        <Text style={styles.emptySubtitle}>{t('property.noPropertiesSubtext')}</Text>
      </View>
    );
  }, [
    emptyMessageShort,
    t,
    listLoadingEmpty,
    exploreFailureKind,
    exploreSections.length,
    isOffline,
    refreshExploreCityHome,
  ]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.container}>
        <Header />
        <InfoBanner showCarousel={carouselBannerVisible} />
        <DraftResumeBubble />
        
        <FlatList
          style={styles.content}
          data={exploreSections}
          renderItem={renderExploreSection}
          keyExtractor={exploreKeyExtractor}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[scrollContentStyle, TAB_BAR_SPACE_STYLE]}
          ListHeaderComponent={listHeader}
          ListFooterComponent={listFooter}
          ListEmptyComponent={listEmptyComponent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#e67e22"
            />
          }
          onScroll={onExploreScroll}
          scrollEventThrottle={16}
          removeClippedSubviews={false}
          maxToRenderPerBatch={6}
          windowSize={9}
          initialNumToRender={5}
          updateCellsBatchingPeriod={50}
        />

        <TeddyExploreFab
          bottomOffset={TAB_BAR_SPACE - 4}
          fabVisibleFromScroll={teddyFabVisibleFromScroll}
        />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
    marginTop: 0,
    paddingTop: 0,
    marginBottom: 0,
    paddingBottom: 0,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  content: {
    flex: 1,
    marginTop: 0,
    paddingTop: 0,
    marginBottom: 0,
    paddingBottom: 0,
    marginLeft: 0,
    paddingLeft: 0,
    marginRight: 0,
    paddingRight: 0,
  },
  scrollContent: {
    paddingBottom: 20,
    paddingTop: 0,
    marginTop: 0,
    flexGrow: 1,
    paddingLeft: 0,
    paddingRight: 0,
    marginLeft: 0,
    marginRight: 0,
  },
  warmupContainer: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 12,
  },
  warmupRow: {
    flexDirection: 'row',
    gap: 12,
  },
  warmupCard: {
    height: 216,
    flex: 1,
    minWidth: 170,
    borderRadius: 14,
    backgroundColor: '#eef2f7',
  },
  rentalTypePills: {
    flexDirection: 'row',
    marginHorizontal: 20,
    marginTop: 12,
    marginBottom: 8,
    gap: 10,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: '#f0f0f0',
    gap: 6,
  },
  pillActive: {
    backgroundColor: '#e67e22',
  },
  pillActiveMonthly: {
    backgroundColor: '#0d9488',
  },
  pillText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
  },
  pillTextActive: {
    color: '#fff',
  },
  pillTextActiveMonthly: {
    color: '#fff',
  },
  section: {
    marginTop: 8,
    marginBottom: 0,
  },
  sectionHeader: {
    marginHorizontal: 20,
    marginBottom: 15,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  exploreSection: {
    marginBottom: 14,
  },
  exploreIntroHeader: {
    paddingHorizontal: EXPLORE_GUTTER,
    marginBottom: 4,
  },
  exploreSectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: EXPLORE_GUTTER,
    marginBottom: 10,
    gap: 10,
  },
  exploreSectionTitles: {
    flex: 1,
    minWidth: 0,
  },
  exploreCityTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#0f172a',
  },
  exploreCitySubtitle: {
    marginTop: 4,
    fontSize: 13,
    color: '#64748b',
  },
  exploreVoirTout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  exploreVoirToutText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  exploreRowContent: {
    paddingLeft: EXPLORE_GUTTER,
    /** Plus d’air à droite pour ne pas coller la dernière carte au bord. */
    paddingRight: EXPLORE_GUTTER + 16,
    paddingBottom: 4,
  },
  exploreCardWrap: {
    marginRight: 12,
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    textAlign: 'center',
    marginBottom: 10,
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#6c757d',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 5,
  },
  propertiesGrid: {
    paddingHorizontal: 20,
  },
  loadingText: {
    fontSize: 18,
    color: '#6c757d',
  },
  errorText: {
    fontSize: 18,
    color: '#dc3545',
  },
  vehiclesPromoSection: {
    marginHorizontal: HOME_EXPLORE_HORIZONTAL_GUTTER,
    marginTop: 8,
    marginBottom: 16,
    alignSelf: 'stretch',
  },
  vehiclesPromoSectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 12,
  },
  vehiclesPromoCard: {
    overflow: 'hidden',
    backgroundColor: '#1e293b',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(15, 23, 42, 0.12)',
    alignSelf: 'stretch',
  },
  vehiclesPromoBgImage: {
    width: '100%',
    minHeight: 240,
    justifyContent: 'flex-end',
  },
  vehiclesPromoScrim: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.06)',
  },
  vehiclesPromoScrimBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '48%',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  vehiclesPromoContent: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    gap: 6,
    marginHorizontal: 14,
    marginBottom: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.28)',
  },
  vehiclesPromoEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: '#FFFFFF',
    marginBottom: 2,
    textShadowColor: 'rgba(0, 0, 0, 0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  vehiclesPromoTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
    lineHeight: 28,
    letterSpacing: -0.3,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  vehiclesPromoDescription: {
    marginTop: 2,
    marginBottom: 8,
    fontSize: 14,
    fontWeight: '500',
    color: '#FFFFFF',
    lineHeight: 20,
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  vehiclesPromoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: VEHICLE_COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 6,
    marginTop: 4,
  },
  vehiclesPromoButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  ownerServicesSection: {
    marginHorizontal: HOME_EXPLORE_HORIZONTAL_GUTTER,
    marginTop: 4,
    marginBottom: 8,
  },
  ownerServicesTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  ownerServicesSubtitle: {
    marginTop: 2,
    marginBottom: 12,
    fontSize: 14,
    color: '#64748b',
  },
  ownerServicesGrid: {
    flexDirection: 'row',
    gap: 12,
  },
  ownerServiceSquare: {
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(15, 23, 42, 0.12)',
  },
  ownerServiceSquareBg: {
    flex: 1,
    width: '100%',
    height: '100%',
    justifyContent: 'flex-end',
  },
  ownerServiceSquareContent: {
    paddingHorizontal: 10,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
  },
  ownerServiceSquareLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.88)',
    marginBottom: 3,
  },
  ownerServiceSquareTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 3,
  },
  ownerServiceSquareDesc: {
    fontSize: 11,
    lineHeight: 15,
    color: 'rgba(255,255,255,0.9)',
    marginBottom: 8,
    fontWeight: '500',
  },
  ownerServiceSquareCta: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.3)',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  ownerServiceSquareCtaText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  ownerServiceSquareWaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    backgroundColor: '#25D366',
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  ownerServiceSquareWaBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
});

export default HomeScreen;