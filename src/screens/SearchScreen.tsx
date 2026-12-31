import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Platform,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRoute, RouteProp, useNavigation, useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useProperties } from '../hooks/useProperties';
import { usePropertySorting, SortOption } from '../hooks/usePropertySorting';
import { useSearchLogOnResults } from '../utils/searchLog';
import { useApprovedMonthlyRentalListings } from '../hooks/useApprovedMonthlyRentalListings';
import { useApprovedHotelRooms } from '../hooks/useApprovedHotelRooms';
import { Property, SearchFilters, RootStackParamList } from '../types';
import type { MonthlyRentalListing } from '../types';
import PropertyCard from '../components/PropertyCard';
import MonthlyRentalListingCard from '../components/MonthlyRentalListingCard';
import HotelRoomCard from '../components/HotelRoomCard';
import FiltersModal from '../components/FiltersModal';
import SearchResultsHeader from '../components/SearchResultsHeader';
import SearchFormModal, { type StaySearchType } from '../components/SearchFormModal';
import SearchResultsView from '../components/SearchResultsView';
import StayListingMapView, { type StayMapMarker } from '../components/StayListingMapView';
import { supabase } from '../services/supabase';
import { useSearchDatesContext } from '../contexts/SearchDatesContext';
import { loadRecentSearches, pushRecentSearch } from '../lib/recentSearches';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { useLanguage } from '../contexts/LanguageContext';
import { HOTEL_COLORS, MONTHLY_RENTAL_COLORS } from '../constants/colors';
import { getPublicPropertyListVersion } from '../utils/publicPropertyListVersion';
import { rememberPropertySeed } from '../lib/propertySeed';

const SEARCH_LIST_PAGE_SIZE = 30;

/** Type passé via navigation ; `null` = aucun choix (ne pas pré-sélectionner Résidence). */
const parseRouteStayType = (raw?: string | null): StaySearchType | null => {
  if (raw === 'monthly' || raw === 'hotel' || raw === 'short_term') return raw;
  return null;
};

type SearchScreenRouteProp = RouteProp<RootStackParamList, 'Search'>;

const SearchScreen: React.FC = () => {
  const route = useRoute<SearchScreenRouteProp>();
  const navigation = useNavigation();
  const { t, language } = useLanguage();
  const dateLocale = language === 'en' ? 'en-GB' : 'fr-FR';
  const { monthlyRental, hotel: hotelEnabled, loading: flagsLoading } = useFeatureFlags();
  const [hasHotels, setHasHotels] = useState<boolean | null>(null);
  const [hasMonthly, setHasMonthly] = useState<boolean | null>(null);

  useEffect(() => {
    if (flagsLoading) return;
    let cancelled = false;
    (async () => {
      if (!hotelEnabled) {
        setHasHotels(false);
      } else {
        const { count } = await supabase
          .from('hotel_establishments')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'active')
          .eq('hidden_by_admin', false)
          .eq('hide_from_home', false);
        if (!cancelled) setHasHotels((count ?? 0) > 0);
      }
      if (!monthlyRental) {
        setHasMonthly(false);
      } else {
        const { count } = await supabase
          .from('monthly_rental_listings')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'approved')
          .eq('hidden_by_admin', false);
        if (!cancelled) setHasMonthly((count ?? 0) > 0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [flagsLoading, hotelEnabled, monthlyRental]);

  const routeInitialType = parseRouteStayType(
    (route.params as any)?.initialRentalType ?? (route.params as any)?.rentalType,
  );
  
  const [shortTermSearchQuery, setShortTermSearchQuery] = useState(route.params?.destination || '');
  const [monthlySearchQuery, setMonthlySearchQuery] = useState(route.params?.destination || '');
  const [hotelSearchQuery, setHotelSearchQuery] = useState(route.params?.destination || '');
  const [filters, setFilters] = useState<SearchFilters>(() => {
    // Pas de type par défaut : évite de présenter « Résidence » comme déjà choisi.
    // Types expérimentaux : attendre le gate admin avant d’activer.
    if (routeInitialType === 'monthly' || routeInitialType === 'hotel') {
      return {};
    }
    return routeInitialType ? { rentalType: routeInitialType } : {};
  });
  const initialRentalTypeApplied = useRef(false);
  const [showFilters, setShowFilters] = useState(false);
  const resumeSearchFormAfterFiltersRef = useRef(false);
  // Utiliser sortBy des filtres, avec fallback sur 'popular'
  const sortBy = (filters.sortBy || 'popular') as SortOption;
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSubmittedSearch, setHasSubmittedSearch] = useState(false);
  const [showSearchForm, setShowSearchForm] = useState(true);
  const [isMapView, setIsMapView] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { properties, loading, error, fetchProperties, refreshProperties } = useProperties();
  const lastHandledCatalogVersionRef = useRef<number | null>(null);
  const sortedProperties = usePropertySorting(properties, sortBy);

  const [searchListPage, setSearchListPage] = useState(1);
  useEffect(() => {
    setSearchListPage(1);
  }, [properties]);

  const sortedPropertiesVisible = useMemo(
    () => sortedProperties.slice(0, searchListPage * SEARCH_LIST_PAGE_SIZE),
    [sortedProperties, searchListPage]
  );
  const hasMoreSearchListItems = sortedProperties.length > sortedPropertiesVisible.length;

  const handleSearchListEndReached = useCallback(() => {
    if (!hasMoreSearchListItems) return;
    setSearchListPage((p) => p + 1);
  }, [hasMoreSearchListItems]);

  const searchListFooter = useMemo(() => {
    if (sortedProperties.length === 0) return null;
    return (
      <View style={styles.searchListFooter}>
        <Text style={styles.searchListFooterText}>
          {t('search.showingCount', {
            visible: String(sortedPropertiesVisible.length),
            total: String(sortedProperties.length),
          })}
        </Text>
        {hasMoreSearchListItems ? (
          <Text style={styles.searchListFooterHint}>{t('search.scrollForMore')}</Text>
        ) : null}
      </View>
    );
  }, [sortedProperties.length, sortedPropertiesVisible.length, hasMoreSearchListItems, t]);

  const { listings: monthlyListings, loading: monthlyLoading, fetchListings: fetchMonthlyListings } = useApprovedMonthlyRentalListings();
  const {
    rooms: hotelRooms,
    loading: hotelLoading,
    fetchRooms: fetchHotelRooms,
  } = useApprovedHotelRooms();
  const { dates: searchDates, setDates: saveSearchDates } = useSearchDatesContext();
  
  // États pour les dates et voyageurs (initialiser depuis le context, mais seulement si définis)
  const [checkIn, setCheckIn] = useState<string>(searchDates.checkIn || '');
  const [checkOut, setCheckOut] = useState<string>(searchDates.checkOut || '');
  const [adults, setAdults] = useState(searchDates.adults || 1);
  const [children, setChildren] = useState(searchDates.children || 0);
  const [babies, setBabies] = useState(searchDates.babies || 0);

  // Appliquer initialRentalType une fois le gate admin résolu (seulement si passé en params)
  useEffect(() => {
    const initial = parseRouteStayType(
      (route.params as any)?.initialRentalType ?? (route.params as any)?.rentalType,
    );
    if (initialRentalTypeApplied.current) return;

    // Ouverture générique (barre de recherche) : aucun type pré-sélectionné
    if (!initial) {
      initialRentalTypeApplied.current = true;
      return;
    }

    if (initial === 'monthly' || initial === 'hotel') {
      if (flagsLoading) return;
      if (initial === 'monthly' && !monthlyRental) {
        initialRentalTypeApplied.current = true;
        return;
      }
      if (initial === 'hotel' && !hotelEnabled) {
        initialRentalTypeApplied.current = true;
        return;
      }
    }

    initialRentalTypeApplied.current = true;
    setFilters((prev) => ({ ...prev, rentalType: initial }));
  }, [route.params, monthlyRental, hotelEnabled, flagsLoading]);

  // Synchroniser avec le context quand il change
  useEffect(() => {
    // Synchroniser seulement si les dates sont définies dans le contexte
    // Ne pas afficher de dates par défaut si elles ne sont pas explicitement définies
    if (searchDates.checkIn !== undefined && searchDates.checkIn !== '' && searchDates.checkIn !== checkIn) {
      console.log('📅 SearchScreen - Synchronisation checkIn depuis context:', searchDates.checkIn);
      setCheckIn(searchDates.checkIn);
    } else if (searchDates.checkIn === undefined || searchDates.checkIn === '') {
      // Si la date n'est pas définie dans le contexte, la réinitialiser
      if (checkIn !== '') {
        setCheckIn('');
      }
    }
    if (searchDates.checkOut !== undefined && searchDates.checkOut !== '' && searchDates.checkOut !== checkOut) {
      console.log('📅 SearchScreen - Synchronisation checkOut depuis context:', searchDates.checkOut);
      setCheckOut(searchDates.checkOut);
    } else if (searchDates.checkOut === undefined || searchDates.checkOut === '') {
      // Si la date n'est pas définie dans le contexte, la réinitialiser
      if (checkOut !== '') {
        setCheckOut('');
      }
    }
    if (searchDates.adults !== undefined && searchDates.adults !== adults) {
      console.log('📅 SearchScreen - Synchronisation adults depuis context:', searchDates.adults);
      setAdults(searchDates.adults);
    }
    if (searchDates.children !== undefined && searchDates.children !== children) {
      console.log('📅 SearchScreen - Synchronisation children depuis context:', searchDates.children);
      setChildren(searchDates.children);
    }
    if (searchDates.babies !== undefined && searchDates.babies !== babies) {
      console.log('📅 SearchScreen - Synchronisation babies depuis context:', searchDates.babies);
      setBabies(searchDates.babies);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDates.checkIn, searchDates.checkOut, searchDates.adults, searchDates.children, searchDates.babies]);


  const stayPresenceReady =
    !flagsLoading && (!hotelEnabled || hasHotels !== null) && (!monthlyRental || hasMonthly !== null);
  const offerHotel = hotelEnabled && hasHotels === true;
  const offerMonthly = monthlyRental && hasMonthly === true;
  const showStayTypeSwitch = stayPresenceReady && (offerHotel || offerMonthly);
  const rentalType = ((): StaySearchType | null => {
    const raw = filters.rentalType as StaySearchType | 'all' | undefined;
    if (!raw || raw === 'all') {
      // Sans hôtel ni bail publié : résidence seule, pas de choix à afficher.
      if (stayPresenceReady && !showStayTypeSwitch) return 'short_term';
      return null;
    }
    if (stayPresenceReady && raw === 'monthly' && !offerMonthly) return 'short_term';
    if (stayPresenceReady && raw === 'hotel' && !offerHotel) return 'short_term';
    return raw;
  })();
  const currentSearchQuery =
    rentalType === 'monthly'
      ? monthlySearchQuery
      : rentalType === 'hotel'
        ? hotelSearchQuery
        : shortTermSearchQuery;

  const guestsTotal = adults + children + babies;
  // Les dates affichées peuvent venir de la mémoire du téléphone sans être dans `filters` :
  // toujours les joindre, sinon des logements bloqués reviennent dans les résultats.
  const withStay = useCallback(
    (f: SearchFilters): SearchFilters => ({
      ...f,
      checkIn: checkIn || undefined,
      checkOut: checkOut || undefined,
      adults,
      children,
      babies,
      guests: guestsTotal,
    }),
    [checkIn, checkOut, adults, children, babies, guestsTotal],
  );

  useEffect(() => {
    if (!hasSubmittedSearch || rentalType !== 'short_term') return;
    if (shortTermSearchQuery) {
      fetchProperties(withStay({ ...filters, city: shortTermSearchQuery }));
    } else {
      fetchProperties(withStay(filters));
    }
  }, [hasSubmittedSearch, shortTermSearchQuery, filters, rentalType, withStay]);

  // Reporting : recherche et filtres utilisés (anonyme), une fois les résultats affichés.
  useSearchLogOnResults('residences', properties, loading, hasSubmittedSearch && rentalType === 'short_term', () => ({
    destination: shortTermSearchQuery || filters.city,
    checkIn,
    checkOut,
    guests: checkIn ? guestsTotal : null,
    filters: { ...filters, rentalType: undefined, isFurnished: undefined, starRating: undefined },
  }));
  useSearchLogOnResults('monthly', monthlyListings, monthlyLoading, hasSubmittedSearch && rentalType === 'monthly', () => ({
    destination: monthlySearchQuery,
    filters: { minBedrooms: filters.bedrooms, isFurnished: filters.isFurnished },
  }));
  useSearchLogOnResults('hotels', hotelRooms, hotelLoading, hasSubmittedSearch && rentalType === 'hotel', () => ({
    destination: hotelSearchQuery,
    checkIn,
    checkOut,
    guests: checkIn ? guestsTotal : null,
    filters: { starRating: filters.starRating },
  }));

  useFocusEffect(
    useCallback(() => {
      if (!hasSubmittedSearch || rentalType !== 'short_term') return;
      const v = getPublicPropertyListVersion();
      if (lastHandledCatalogVersionRef.current === null) {
        lastHandledCatalogVersionRef.current = v;
        return;
      }
      if (v > lastHandledCatalogVersionRef.current) {
        lastHandledCatalogVersionRef.current = v;
        if (shortTermSearchQuery) {
          refreshProperties(withStay({ ...filters, city: shortTermSearchQuery }));
        } else {
          refreshProperties(withStay(filters));
        }
      }
    }, [hasSubmittedSearch, rentalType, shortTermSearchQuery, filters, refreshProperties, withStay])
  );

  const onRefresh = useCallback(async () => {
    if (!hasSubmittedSearch || rentalType !== 'short_term') return;
    setRefreshing(true);
    try {
      if (shortTermSearchQuery) {
        await refreshProperties(withStay({ ...filters, city: shortTermSearchQuery }));
      } else {
        await refreshProperties(withStay(filters));
      }
    } finally {
      setRefreshing(false);
    }
  }, [hasSubmittedSearch, rentalType, shortTermSearchQuery, filters, refreshProperties, withStay]);

  useEffect(() => {
    if (!hasSubmittedSearch || rentalType !== 'monthly') return;
    fetchMonthlyListings({
      city: monthlySearchQuery || undefined,
      bedrooms: filters.bedrooms,
      isFurnished: filters.isFurnished,
      centerLat: filters.centerLat,
      centerLng: filters.centerLng,
      radiusKm: filters.radiusKm,
    });
  }, [hasSubmittedSearch, rentalType, monthlySearchQuery, filters.bedrooms, filters.isFurnished, filters.centerLat, filters.centerLng, filters.radiusKm, fetchMonthlyListings]);

  useEffect(() => {
    if (!hasSubmittedSearch || rentalType !== 'hotel') return;
    fetchHotelRooms({
      city: hotelSearchQuery || undefined,
      starRating: filters.starRating,
      centerLat: filters.centerLat,
      centerLng: filters.centerLng,
      radiusKm: filters.radiusKm,
      checkIn: checkIn || undefined,
      checkOut: checkOut || undefined,
      guests: adults + children + babies,
    });
  }, [
    hasSubmittedSearch,
    rentalType,
    hotelSearchQuery,
    filters.starRating,
    filters.centerLat,
    filters.centerLng,
    filters.radiusKm,
    checkIn,
    checkOut,
    adults,
    children,
    babies,
    fetchHotelRooms,
  ]);

  // Charger l’historique des destinations (AsyncStorage)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await loadRecentSearches();
      if (!cancelled) setRecentSearches(list);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const rememberSearch = useCallback(async (query: string) => {
    const term = query.trim();
    if (!term) return;
    const next = await pushRecentSearch(term);
    setRecentSearches(next);
  }, []);

  const handleSearch = async (query: string, options?: { forceFetch?: boolean }) => {
    if (rentalType === 'monthly') {
      setMonthlySearchQuery(query);
    } else if (rentalType === 'hotel') {
      setHotelSearchQuery(query);
    } else {
      setShortTermSearchQuery(query);
    }

    if (!query.trim()) {
      setSelectedLocation(null);
      if (!hasSubmittedSearch) return;
      setIsSearching(true);
      try {
        if (rentalType === 'monthly') {
          await fetchMonthlyListings({ bedrooms: filters.bedrooms, isFurnished: filters.isFurnished });
        } else if (rentalType === 'hotel') {
          await fetchHotelRooms({
            starRating: filters.starRating,
            checkIn: checkIn || undefined,
            checkOut: checkOut || undefined,
            guests: adults + children + babies,
          });
        } else {
          await fetchProperties(withStay({
            ...filters,
            city: '',
            centerLat: undefined,
            centerLng: undefined,
          }));
        }
      } finally {
        setIsSearching(false);
      }
      return;
    }

    if (!hasSubmittedSearch && !options?.forceFetch) return;

    setIsSearching(true);
    
    if (rentalType === 'monthly') {
      try {
        if (query.trim()) {
          await rememberSearch(query);
          await fetchMonthlyListings({
            city: query || undefined,
            bedrooms: filters.bedrooms,
            isFurnished: filters.isFurnished,
            centerLat: filters.centerLat,
            centerLng: filters.centerLng,
            radiusKm: filters.radiusKm,
          });
        } else {
          await fetchMonthlyListings({ bedrooms: filters.bedrooms, isFurnished: filters.isFurnished });
        }
      } finally {
        setIsSearching(false);
      }
      return;
    }

    if (rentalType === 'hotel') {
      try {
        if (query.trim()) {
          await rememberSearch(query);
          await fetchHotelRooms({
            city: query || undefined,
            starRating: filters.starRating,
            centerLat: filters.centerLat,
            centerLng: filters.centerLng,
            radiusKm: filters.radiusKm,
            checkIn: checkIn || undefined,
            checkOut: checkOut || undefined,
            guests: adults + children + babies,
          });
        } else {
          await fetchHotelRooms({
            starRating: filters.starRating,
            checkIn: checkIn || undefined,
            checkOut: checkOut || undefined,
            guests: adults + children + babies,
          });
        }
      } finally {
        setIsSearching(false);
      }
      return;
    }

    if (query.trim()) {
      await rememberSearch(query);
      
      try {
        // Si un rayon est spécifié, récupérer les coordonnées de la localisation
        let centerLat: number | undefined = filters.centerLat;
        let centerLng: number | undefined = filters.centerLng;
        
        // Si un rayon est défini mais pas de coordonnées, les récupérer
        if (filters.radiusKm && filters.radiusKm > 0 && (!centerLat || !centerLng)) {
          try {
            // Chercher la localisation dans la base de données
            const { data: locationData } = await supabase
              .from('locations')
              .select('id, name, latitude, longitude, type')
              .or(`name.ilike.%${query.trim()}%,name.eq.${query.trim()}`)
              .limit(1)
              .single();
            
            if (locationData?.latitude && locationData?.longitude) {
              centerLat = locationData.latitude;
              centerLng = locationData.longitude;
              setSelectedLocation({ lat: centerLat, lng: centerLng });
              console.log(`📍 Coordonnées trouvées pour "${query}": [${centerLat}, ${centerLng}]`);
            } else {
              // Si pas trouvé, chercher dans les villes, communes, quartiers
              const { data: locations } = await supabase
                .from('locations')
                .select('latitude, longitude')
                .or(`name.ilike.%${query.trim()}%`)
                .limit(1)
                .single();
              
              if (locations?.latitude && locations?.longitude) {
                centerLat = locations.latitude;
                centerLng = locations.longitude;
                setSelectedLocation({ lat: centerLat, lng: centerLng });
                console.log(`📍 Coordonnées trouvées (recherche large) pour "${query}": [${centerLat}, ${centerLng}]`);
              }
            }
          } catch (err) {
            console.error('Erreur lors de la récupération des coordonnées:', err);
            // Continuer sans coordonnées si erreur
          }
        }
        
        // Construire les filtres de recherche
        const searchFilters: SearchFilters = {
          ...filters,
          city: query,
          checkIn,
          checkOut,
          adults,
          children,
          babies,
          guests: adults + children + babies,
          // Ajouter les coordonnées si trouvées et qu'un rayon est défini
          centerLat: filters.radiusKm && filters.radiusKm > 0 ? centerLat : undefined,
          centerLng: filters.radiusKm && filters.radiusKm > 0 ? centerLng : undefined,
        };

        console.log('🔎 [SearchScreen] fetchProperties', {
          query,
          rentalType,
          city: searchFilters.city,
          centerLat: searchFilters.centerLat ?? null,
          centerLng: searchFilters.centerLng ?? null,
          radiusKm: searchFilters.radiusKm ?? null,
          guests: searchFilters.guests ?? null,
          checkIn: searchFilters.checkIn ?? null,
          checkOut: searchFilters.checkOut ?? null,
          selectedLocation,
        });
        
        if (rentalType === 'monthly') {
          await fetchMonthlyListings({
            city: query || undefined,
            bedrooms: filters.bedrooms,
            isFurnished: filters.isFurnished,
          });
        } else {
          await fetchProperties(searchFilters);
        }
      } finally {
        setIsSearching(false);
      }
    }
  };

  const handleSuggestionSelect = async (suggestion: any) => {
    // Récupérer les coordonnées du lieu sélectionné si disponible
    let centerLat: number | undefined;
    let centerLng: number | undefined;

    if (suggestion.latitude && suggestion.longitude) {
      centerLat = suggestion.latitude;
      centerLng = suggestion.longitude;
      setSelectedLocation({ lat: centerLat, lng: centerLng });
    } else if (suggestion.id && !String(suggestion.id).startsWith('osm_') && !String(suggestion.id).startsWith('recent_')) {
      try {
        const { data } = await supabase
          .from('locations')
          .select('latitude, longitude')
          .eq('id', suggestion.id)
          .single();

        if (data?.latitude && data?.longitude) {
          centerLat = data.latitude;
          centerLng = data.longitude;
          setSelectedLocation({ lat: centerLat, lng: centerLng });
        }
      } catch (err) {
        console.error('Erreur lors de la récupération des coordonnées:', err);
      }
    }

    const isMapPlace =
      Boolean(suggestion.fromMap) || String(suggestion.id || '').startsWith('osm_');
    const defaultRadiusKm = 12;

    if (rentalType === 'monthly') {
      setMonthlySearchQuery(suggestion.text);
      setFilters((prev) => ({
        ...prev,
        city: suggestion.text,
        centerLat,
        centerLng,
        radiusKm:
          prev.radiusKm && prev.radiusKm > 0
            ? prev.radiusKm
            : isMapPlace && centerLat != null && centerLng != null
              ? defaultRadiusKm
              : prev.radiusKm,
      }));
      return;
    }
    setShortTermSearchQuery(suggestion.text);
    
    // Mettre à jour les filtres avec la nouvelle ville sélectionnée et les coordonnées
    const newFilters: SearchFilters = {
      ...filters,
      city: suggestion.text,
      checkIn,
      checkOut,
      adults,
      children,
      babies,
      guests: adults + children + babies,
      centerLat,
      centerLng,
      // Lieu hors base : forcer un rayon pour trouver les logements proches
      radiusKm:
        filters.radiusKm && filters.radiusKm > 0
          ? filters.radiusKm
          : isMapPlace && centerLat != null && centerLng != null
            ? defaultRadiusKm
            : filters.radiusKm,
    };
    setFilters(newFilters);
    console.log('🔎 [SearchScreen] suggestion sélectionnée', {
      text: suggestion.text,
      id: suggestion.id,
      fromMap: Boolean(suggestion.fromMap),
      centerLat: centerLat ?? null,
      centerLng: centerLng ?? null,
      radiusKm: newFilters.radiusKm ?? null,
      isMapPlace,
    });
  };


  const handleMonthlyListingPress = (listing: MonthlyRentalListing) => {
    navigation.navigate('MonthlyRentalListingDetail' as never, { listingId: listing.id });
  };

  const handlePropertyPress = useCallback(
    (property: Property) => {
      const datesToPass = {
        checkIn: checkIn || searchDates.checkIn,
        checkOut: checkOut || searchDates.checkOut,
        adults: adults || searchDates.adults || 1,
        children: children || searchDates.children || 0,
        babies: babies || searchDates.babies || 0,
      };

      if (__DEV__) {
        console.log('📅 SearchScreen - handlePropertyPress avec dates:', {
          localCheckIn: checkIn,
          localCheckOut: checkOut,
          contextCheckIn: searchDates.checkIn,
          contextCheckOut: searchDates.checkOut,
          datesToPass,
        });
      }

      rememberPropertySeed(property);
      navigation.navigate('PropertyDetails', {
        propertyId: property.id,
        ...datesToPass,
      });
    },
    [navigation, checkIn, checkOut, adults, children, babies, searchDates]
  );

  const renderPropertyCard = useCallback(
    ({ item }: { item: Property }) => (
      <PropertyCard property={item} onPress={handlePropertyPress} variant="list" />
    ),
    [handlePropertyPress]
  );

  const propertyFlatListPerf = {
    removeClippedSubviews: Platform.OS === 'android',
    maxToRenderPerBatch: 8,
    windowSize: 5,
    initialNumToRender: 6,
    updateCellsBatchingPeriod: 50,
  } as const;

  const closeFilters = () => {
    setShowFilters(false);
    if (resumeSearchFormAfterFiltersRef.current) {
      resumeSearchFormAfterFiltersRef.current = false;
      setShowSearchForm(true);
    }
  };

  const openFiltersFromSearchForm = () => {
    resumeSearchFormAfterFiltersRef.current = true;
    setShowSearchForm(false);
    setShowFilters(true);
  };

  const handleFilterChange = (newFilters: SearchFilters) => {
    const rt = (newFilters.rentalType ?? 'short_term') as StaySearchType;
    const prevRt = (filters.rentalType ?? 'short_term') as StaySearchType;

    // Garder la destination quand on change de type (résidence ↔ hôtel ↔ bail longue durée)
    const dest =
      (prevRt === 'monthly'
        ? monthlySearchQuery
        : prevRt === 'hotel'
          ? hotelSearchQuery
          : shortTermSearchQuery) ||
      shortTermSearchQuery ||
      hotelSearchQuery ||
      monthlySearchQuery ||
      '';

    if (rt === 'short_term') setShortTermSearchQuery(dest);
    else if (rt === 'monthly') setMonthlySearchQuery(dest);
    else setHotelSearchQuery(dest);

    setFilters(newFilters);

    if (!hasSubmittedSearch) return;

    if (rt === 'short_term') {
      fetchProperties({
        ...newFilters,
        city: dest,
        checkIn,
        checkOut,
        adults,
        children,
        babies,
        guests: adults + children + babies,
      });
    } else if (rt === 'monthly') {
      fetchMonthlyListings({
        city: dest || undefined,
        bedrooms: newFilters.bedrooms,
        isFurnished: newFilters.isFurnished,
        centerLat: newFilters.centerLat,
        centerLng: newFilters.centerLng,
        radiusKm: newFilters.radiusKm,
      });
    } else if (rt === 'hotel') {
      fetchHotelRooms({
        city: dest || undefined,
        starRating: newFilters.starRating,
        checkIn: checkIn || undefined,
        checkOut: checkOut || undefined,
        guests: adults + children + babies,
      });
    }
  };


  const handleClearAllFilters = () => {
    setHasSubmittedSearch(false);
    setShowSearchForm(true);
    const clearedFilters: SearchFilters = { rentalType };
    setFilters(clearedFilters);
    if (rentalType === 'monthly') {
      setMonthlySearchQuery('');
      fetchMonthlyListings({});
    } else if (rentalType === 'hotel') {
      setHotelSearchQuery('');
      fetchHotelRooms({
        checkIn: checkIn || undefined,
        checkOut: checkOut || undefined,
        guests: adults + children + babies,
      });
    } else {
      setShortTermSearchQuery('');
      fetchProperties({ 
        ...clearedFilters, 
        city: '',
        checkIn,
        checkOut,
        adults,
        children,
        babies,
        guests: adults + children + babies
      });
    }
  };

  const handleScroll = (event: any) => {
    // Ne plus gérer le collapse automatique au scroll
    // Le header se contrôle uniquement par le bouton recherche
  };

  const handleSearchButtonPress = async (queryFromForm?: string) => {
    if (showStayTypeSwitch && !rentalType) {
      Alert.alert(
        t('search.typeRequired'),
        t('search.typeRequiredDesc'),
        [{ text: t('common.ok') }]
      );
      return;
    }

    const query = (queryFromForm ?? currentSearchQuery).trim();

    if (!query) {
      Alert.alert(
        t('search.cityRequired'),
        t('search.cityRequiredDesc'),
        [{ text: t('common.ok') }]
      );
      return;
    }

    Keyboard.dismiss();

    if (rentalType === 'monthly') {
      setMonthlySearchQuery(query);
    } else if (rentalType === 'hotel') {
      setHotelSearchQuery(query);
    } else {
      setShortTermSearchQuery(query);
    }

    setHasSubmittedSearch(true);
    setShowSearchForm(false);
    console.log('🔎 [SearchScreen] bouton Rechercher', {
      query,
      rentalType,
      filters: {
        city: filters.city,
        centerLat: filters.centerLat ?? null,
        centerLng: filters.centerLng ?? null,
        radiusKm: filters.radiusKm ?? null,
        guests: adults + children + babies,
        checkIn: checkIn || null,
        checkOut: checkOut || null,
      },
    });
    await handleSearch(query, { forceFetch: true });
  };

  // Arrivée depuis un bouton « Voir les logements à … » : résultats affichés sans repasser par le formulaire.
  const autoSearchDone = useRef(false);
  useEffect(() => {
    const destination = route.params?.destination;
    if (!route.params?.autoSearch || !destination || rentalType !== 'short_term' || autoSearchDone.current) return;
    autoSearchDone.current = true;
    void handleSearchButtonPress(destination);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params, rentalType]);

  const handleDateGuestsChange = (dates: { checkIn?: string; checkOut?: string }, guests: { adults: number; children: number; babies: number }) => {
    console.log('📅 SearchScreen - handleDateGuestsChange appelé:', { dates, guests });
    
    setCheckIn(dates.checkIn);
    setCheckOut(dates.checkOut);
    setAdults(guests.adults);
    setChildren(guests.children);
    setBabies(guests.babies);
    
    // Sauvegarder les dates dans le context (qui les sauvegarde aussi dans AsyncStorage)
    const datesToSave = {
      checkIn: dates.checkIn,
      checkOut: dates.checkOut,
      adults: guests.adults,
      children: guests.children,
      babies: guests.babies,
    };
    
    console.log('📅 SearchScreen - Appel de saveSearchDates avec:', datesToSave);
    saveSearchDates(datesToSave);
    
    // Mettre à jour les filtres et relancer la recherche
    const newFilters = {
      ...filters,
      checkIn: dates.checkIn,
      checkOut: dates.checkOut,
      adults: guests.adults,
      children: guests.children,
      babies: guests.babies,
      guests: guests.adults + guests.children + guests.babies
    };
    
    setFilters(newFilters);
    if (hasSubmittedSearch) {
      fetchProperties({
        ...newFilters,
        city: shortTermSearchQuery,
      });
    }
  };

  const handleSortChange = (newSort: SortOption) => {
    console.log('🔄 Changement de tri:', newSort);
    // Le tri est appliqué côté client (usePropertySorting) — pas de refetch réseau.
    setFilters((prev) => ({ ...prev, sortBy: newSort as any }));
  };
  
  const handleViewToggle = () => {
    setIsMapView((prev) => !prev);
  };

  const handleRentalModeSwitch = (nextType: StaySearchType) => {
    if (nextType === rentalType) return;
    setIsMapView(false);
    setHasSubmittedSearch(false);
    setShowSearchForm(true);
    setFilters((prev) => ({ ...prev, rentalType: nextType }));
  };

  const getActiveFiltersCount = (): number => {
    let count = 0;
    if (filters.rentalType && filters.rentalType !== 'short_term') count++;
    if (filters.priceMin || filters.priceMax) count++;
    if (filters.propertyType) count++;
    if (filters.bedrooms) count++;
    if (filters.isFurnished !== undefined) count++;
    if (filters.starRating) count++;
    if (filters.guests) count++;
    if (filters.wifi || filters.parking || filters.pool || filters.airConditioning) count++;
    if (filters.amenities && filters.amenities.length > 0) count++;
    if (filters.radiusKm) count++;
    return count;
  };

  const formatDateShort = (dateString?: string) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleDateString(dateLocale, {
      day: 'numeric',
      month: 'short',
    });
  };

  const getDatesText = () => {
    if (!checkIn && !checkOut) return '';
    if (checkIn && checkOut) {
      const checkInDate = new Date(checkIn);
      const checkOutDate = new Date(checkOut);
      const checkInDay = checkInDate.getDate();
      const checkOutDay = checkOutDate.getDate();
      const checkInMonth = checkInDate.toLocaleDateString(dateLocale, { month: 'short' });
      const checkOutMonth = checkOutDate.toLocaleDateString(dateLocale, { month: 'short' });
      
      if (checkInMonth === checkOutMonth) {
        return `${checkInDay}-${checkOutDay} ${checkInMonth}`;
      }
      return `${formatDateShort(checkIn)} - ${formatDateShort(checkOut)}`;
    }
    if (checkIn) return t('search.fromDate').replace('{date}', formatDateShort(checkIn));
    return '';
  };

  const getGuestsText = () => {
    const total = adults + children + babies;
    if (total === 0) return t('search.addGuests');
    if (total === 1) return t('search.guestCount_one');
    return t('search.guestCount_other').replace('{count}', String(total));
  };

  const hasPropertyResults = rentalType === 'short_term' && sortedProperties.length > 0 && !loading && !error;
  const hasHotelResults = rentalType === 'hotel' && hotelRooms.length > 0 && !hotelLoading;
  const hasMonthlyResults = rentalType === 'monthly' && monthlyListings.length > 0 && !monthlyLoading;
  const canShowMapToggle = hasPropertyResults || hasHotelResults || hasMonthlyResults;

  const hotelMapMarkers = useMemo((): StayMapMarker[] => {
    const byEst = new Map<string, StayMapMarker>();
    for (const room of hotelRooms) {
      const est = room.establishment;
      const lat = est.latitude;
      const lng = est.longitude;
      if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const existing = byEst.get(est.id);
      if (!existing || room.price_per_night < existing.price) {
        byEst.set(est.id, {
          id: est.id,
          title: est.title,
          latitude: lat,
          longitude: lng,
          price: room.price_per_night,
          priceSuffix: ` ${t('search.perNight')}`,
          image: est.images?.[0] || room.images?.[0] || null,
          subtitle: room.name,
        });
      }
    }
    return Array.from(byEst.values());
  }, [hotelRooms, t]);

  const monthlyMapMarkers = useMemo((): StayMapMarker[] => {
    return monthlyListings
      .filter(
        (l) =>
          l.latitude != null &&
          l.longitude != null &&
          Number.isFinite(Number(l.latitude)) &&
          Number.isFinite(Number(l.longitude)),
      )
      .map((l) => ({
        id: l.id,
        title: l.title,
        latitude: Number(l.latitude),
        longitude: Number(l.longitude),
        price: l.monthly_rent_price,
        priceSuffix: ` ${t('search.perMonth')}`,
        image: Array.isArray(l.images) ? l.images[0] : null,
        subtitle: l.location || null,
      }));
  }, [monthlyListings, t]);

  const resultsLoading =
    rentalType === 'monthly'
      ? monthlyLoading
      : rentalType === 'hotel'
        ? hotelLoading
        : loading;

  const resultsAccent =
    rentalType === 'monthly'
      ? MONTHLY_RENTAL_COLORS.primary
      : rentalType === 'hotel'
        ? HOTEL_COLORS.primary
        : '#2E7D32';

  const openSearchForm = () => setShowSearchForm(true);
  const closeSearchFormToResults = () => {
    if (hasSubmittedSearch) setShowSearchForm(false);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {hasSubmittedSearch && !showSearchForm ? (
        <View style={styles.resultsTopBar}>
          <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
            <Ionicons name="arrow-back" size={24} color="#333" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.searchSummaryPill} onPress={openSearchForm} activeOpacity={0.85}>
            <Ionicons name="search" size={18} color="#2E7D32" />
            <View style={styles.searchSummaryTexts}>
              <Text style={styles.searchSummaryTitle} numberOfLines={1}>
                {currentSearchQuery || t('search.destination')}
              </Text>
              <Text style={styles.searchSummarySubtitle} numberOfLines={1}>
                {rentalType === 'monthly'
                  ? t('stay.monthly')
                  : rentalType === 'hotel'
                    ? t('category.hotels')
                    : `${getDatesText() || t('search.flexibleDates')} · ${getGuestsText()}`}
              </Text>
            </View>
            <Ionicons name="chevron-down" size={18} color="#6b7280" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.filterButton}
            onPress={() => setShowFilters(true)}
            accessibilityLabel={t('search.filters')}
          >
            <Ionicons name="options-outline" size={24} color="#333" />
            {getActiveFiltersCount() > 0 && (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{getActiveFiltersCount()}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Bouton pour effacer les filtres */}
      {hasSubmittedSearch && !showSearchForm && getActiveFiltersCount() > 0 && (
        <View style={styles.clearFiltersContainer}>
          <TouchableOpacity
            style={styles.clearFiltersButton}
            onPress={handleClearAllFilters}
          >
            <Ionicons name="close-circle" size={16} color="#e74c3c" />
            <Text style={styles.clearFiltersButtonText}>
              {t('search.clearSearch').replace('{count}', String(getActiveFiltersCount()))}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Résultats (affichés seulement après validation) */}
      {hasSubmittedSearch && !showSearchForm && (resultsLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={resultsAccent} />
          <Text style={styles.loadingText}>{t('search.searching')}</Text>
        </View>
      ) : rentalType === 'short_term' && error ? (
        <View style={styles.centerContainer}>
          <Ionicons name="alert-circle" size={48} color="#dc3545" />
          <Text style={styles.errorText}>{t('common.error')}: {error}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => fetchProperties(withStay({ ...filters, city: shortTermSearchQuery }))}
          >
            <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : rentalType === 'hotel' ? (
        hotelRooms.length === 0 ? (
          <View style={styles.noResultsContainer}>
            <Ionicons name="business-outline" size={64} color="#ccc" />
            <Text style={styles.noResultsTitle}>
              {hotelSearchQuery
                ? t('search.noRoomsAt').replace('{city}', hotelSearchQuery)
                : t('search.noRooms')}
            </Text>
            <Text style={styles.noResultsSubtitle}>
              {checkIn && checkOut
                ? t('search.tryOtherDates')
                : t('search.chooseDatesHint')}
            </Text>
          </View>
        ) : isMapView ? (
          <StayListingMapView
            markers={hotelMapMarkers}
            accentColor={HOTEL_COLORS.primary}
            searchCenter={selectedLocation}
            onMarkerPress={(establishmentId) => {
              const room = hotelRooms.find((r) => r.establishment.id === establishmentId);
              (navigation as any).navigate('HotelEstablishmentDetail', {
                establishmentId,
                roomTypeId: room?.id,
                checkIn: checkIn || undefined,
                checkOut: checkOut || undefined,
                guests: adults + children + babies,
              });
            }}
          />
        ) : (
          <FlatList
            data={hotelRooms}
            renderItem={({ item }) => (
              <HotelRoomCard
                room={item}
                onPress={(room) =>
                  (navigation as any).navigate('HotelEstablishmentDetail', {
                    establishmentId: room.establishment.id,
                    roomTypeId: room.id,
                    checkIn: checkIn || undefined,
                    checkOut: checkOut || undefined,
                    guests: adults + children + babies,
                  })
                }
              />
            )}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.propertiesList}
            ListHeaderComponent={
              <SearchResultsHeader
                resultsCount={hotelRooms.length}
                onSortPress={() => {}}
                currentSort={sortBy}
                onViewToggle={handleViewToggle}
                isGridView={isMapView}
                showViewToggle={false}
              />
            }
          />
        )
      ) : rentalType === 'monthly' ? (
        monthlyListings.length === 0 ? (
          <View style={styles.noResultsContainer}>
            <Ionicons name="business-outline" size={64} color="#ccc" />
            <Text style={styles.noResultsTitle}>
              {monthlySearchQuery
                ? t('search.noMonthlyAt').replace('{city}', monthlySearchQuery)
                : t('search.noMonthly')}
            </Text>
            <Text style={styles.noResultsSubtitle}>
              {t('search.tryOtherCity')}
            </Text>
            <TouchableOpacity
              style={styles.clearFiltersButton}
              onPress={() => { setFilters({ rentalType: 'monthly' }); setMonthlySearchQuery(''); fetchMonthlyListings?.({}); }}
            >
              <Text style={styles.clearFiltersButtonText}>{t('search.clearFilters')}</Text>
            </TouchableOpacity>
          </View>
        ) : isMapView ? (
          <StayListingMapView
            markers={monthlyMapMarkers}
            accentColor={MONTHLY_RENTAL_COLORS.primary}
            searchCenter={selectedLocation}
            onMarkerPress={(listingId) => {
              (navigation as any).navigate('MonthlyRentalListingDetail', { listingId });
            }}
          />
        ) : (
          <FlatList
            data={monthlyListings}
            renderItem={({ item }: { item: MonthlyRentalListing }) => (
              <MonthlyRentalListingCard listing={item} onPress={handleMonthlyListingPress} variant="list" />
            )}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.propertiesList}
            {...propertyFlatListPerf}
            ListHeaderComponent={
              <SearchResultsHeader
                resultsCount={monthlyListings.length}
                onSortPress={() => {}}
                currentSort={sortBy}
                onViewToggle={handleViewToggle}
                isGridView={isMapView}
                showViewToggle={false}
              />
            }
          />
        )
      ) : sortedProperties.length === 0 ? (
        <View style={styles.noResultsContainer}>
          <Ionicons name="search" size={64} color="#ccc" />
          <Text style={styles.noResultsTitle}>
            {shortTermSearchQuery
              ? t('search.noHousingAt').replace('{city}', shortTermSearchQuery)
              : t('search.noResults')}
          </Text>
          <Text style={styles.noResultsSubtitle}>
            {shortTermSearchQuery ? t('search.tryOtherLocation') : t('search.startByCity')}
          </Text>
          <View style={styles.suggestionsContainer}>
            <Text style={styles.suggestionsTitle}>{t('search.availableCitiesTitle')}</Text>
            <Text style={styles.suggestionsText}>
              {t('search.availableCitiesList')}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.clearFiltersButton}
            onPress={() => {
              setFilters({});
              setShortTermSearchQuery('');
              fetchProperties(withStay({}));
            }}
          >
            <Text style={styles.clearFiltersButtonText}>{t('search.clearFilters')}</Text>
          </TouchableOpacity>
        </View>
      ) : hasPropertyResults ? (
        isMapView ? (
          <SearchResultsView
            properties={sortedProperties}
            onPropertyPress={handlePropertyPress}
            location={shortTermSearchQuery}
            checkIn={checkIn}
            checkOut={checkOut}
            guests={adults + children + babies}
            searchCenter={selectedLocation}
            searchRadius={filters.radiusKm}
          />
        ) : (
          <FlatList
            data={sortedPropertiesVisible}
            renderItem={renderPropertyCard}
            keyExtractor={(item) => item.id}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.propertiesList}
            {...propertyFlatListPerf}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor="#e67e22"
              />
            }
            onScroll={handleScroll}
            scrollEventThrottle={16}
            onEndReached={handleSearchListEndReached}
            onEndReachedThreshold={0.35}
            ListFooterComponent={searchListFooter}
            ListHeaderComponent={
              <SearchResultsHeader
                resultsCount={sortedProperties.length}
                onSortPress={handleSortChange}
                currentSort={sortBy}
                onViewToggle={handleViewToggle}
                isGridView={isMapView}
                showViewToggle={false}
              />
            }
          />
        )
      ) : (
        <FlatList
          data={sortedPropertiesVisible}
          renderItem={renderPropertyCard}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.propertiesList}
          {...propertyFlatListPerf}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#e67e22"
            />
          }
          onScroll={handleScroll}
          scrollEventThrottle={16}
          onEndReached={handleSearchListEndReached}
          onEndReachedThreshold={0.35}
          ListFooterComponent={searchListFooter}
          ListHeaderComponent={
            <SearchResultsHeader
              resultsCount={sortedProperties.length}
              onSortPress={handleSortChange}
              currentSort={sortBy}
              onViewToggle={handleViewToggle}
              isGridView={isMapView}
              showViewToggle={false}
            />
          }
        />
      ))}

      {/* Bouton flottant Carte/Liste (même logique que l'espace véhicules) */}
      {hasSubmittedSearch && !showSearchForm && canShowMapToggle && (
        <TouchableOpacity
          style={[
            isMapView ? styles.listButton : styles.mapButton,
            rentalType === 'hotel'
              ? { backgroundColor: HOTEL_COLORS.primary }
              : rentalType === 'monthly'
                ? { backgroundColor: MONTHLY_RENTAL_COLORS.primary }
                : null,
          ]}
          onPress={handleViewToggle}
          activeOpacity={0.85}
        >
          <Ionicons name={isMapView ? 'list' : 'map'} size={20} color="#fff" />
          <Text style={isMapView ? styles.listButtonText : styles.mapButtonText}>
            {isMapView ? t('search.list') : t('search.map')}
          </Text>
        </TouchableOpacity>
      )}

      <FiltersModal
        visible={showFilters}
        onClose={closeFilters}
        onApply={handleFilterChange}
        initialFilters={filters}
        lockedRentalType={stayPresenceReady && !showStayTypeSwitch ? 'short_term' : undefined}
        showHotel={offerHotel}
        showMonthly={offerMonthly}
      />

      <SearchFormModal
        visible={showSearchForm}
        canDismissToResults={hasSubmittedSearch}
        onClose={closeSearchFormToResults}
        onBack={() => navigation.goBack()}
        onOpenFilters={openFiltersFromSearchForm}
        rentalType={rentalType}
        onRentalModeSwitch={handleRentalModeSwitch}
        showHotel={offerHotel}
        showMonthly={offerMonthly}
        currentSearchQuery={currentSearchQuery}
        onSearch={handleSearch}
        onSuggestionSelect={handleSuggestionSelect}
        checkIn={checkIn}
        checkOut={checkOut}
        adults={adults}
        children={children}
        babies={babies}
        onDateGuestsChange={handleDateGuestsChange}
        onSearchPress={handleSearchButtonPress}
        isSearching={isSearching}
      />

    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  resultsTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  searchSummaryPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  searchSummaryTexts: {
    flex: 1,
    gap: 2,
  },
  searchSummaryTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1f2937',
  },
  searchSummarySubtitle: {
    fontSize: 12,
    color: '#6b7280',
  },
  searchHeader: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  headerCenter: {
    flex: 1,
    marginHorizontal: 12,
    alignItems: 'flex-start',
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  headerSubtitle: {
    marginTop: 4,
  },
  headerSubtitleText: {
    fontSize: 14,
    color: '#666',
  },
  resultsHeaderTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalCloseButton: {
    padding: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  placeholder: {
    width: 32,
  },
  modalContent: {
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  collapsibleHeader: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 3.84,
    elevation: 5,
  },
  collapsibleHeaderCollapsed: {
    paddingVertical: 8,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  headerContent: {
    paddingHorizontal: 20,
    paddingBottom: 15,
  },
  modeSwitchContainer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  modeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#d6ead7',
    backgroundColor: '#f6fbf6',
  },
  modeChipActive: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  modeChipMonthly: {
    borderColor: '#ccfbf1',
    backgroundColor: '#f0fdfa',
  },
  modeChipMonthlyActive: {
    backgroundColor: '#0d9488',
    borderColor: '#0d9488',
  },
  modeChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2E7D32',
  },
  modeChipTextMonthly: {
    color: '#0d9488',
  },
  modeChipTextActive: {
    color: '#fff',
  },
  monthlySearchHint: {
    marginTop: 12,
    fontSize: 13,
    color: '#0d9488',
    backgroundColor: '#f0fdfa',
    borderWidth: 1,
    borderColor: '#ccfbf1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  collapsedIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  collapsedText: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  backButton: {
    padding: 5,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    flex: 1,
    textAlign: 'center',
  },
  headerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  viewToggleButton: {
    padding: 8,
  },
  mapButton: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2E7D32',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 6,
  },
  mapButtonText: {
    marginLeft: 8,
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  listButton: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1f2937',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 6,
  },
  listButtonText: {
    marginLeft: 8,
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  filterButton: {
    padding: 8,
    position: 'relative',
  },
  filterBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: '#dc3545',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  loadingText: {
    fontSize: 16,
    color: '#666',
    marginTop: 10,
  },
  errorText: {
    fontSize: 16,
    color: '#dc3545',
    marginTop: 10,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: '#2E7D32',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 15,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  content: {
    flex: 1,
  },
  noResultsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  noResultsTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 20,
    marginBottom: 10,
  },
  noResultsSubtitle: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 30,
  },
  clearFiltersButton: {
    backgroundColor: '#2E7D32',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 8,
  },
  clearFiltersButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  suggestionsContainer: {
    marginTop: 20,
    marginBottom: 10,
    padding: 15,
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e9ecef',
  },
  suggestionsTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 5,
  },
  suggestionsText: {
    fontSize: 12,
    color: '#666',
    lineHeight: 18,
  },
  propertiesList: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 10,
  },
  searchListFooter: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  searchListFooterText: {
    fontSize: 13,
    color: '#666',
  },
  searchListFooterHint: {
    fontSize: 12,
    color: '#999',
    marginTop: 4,
  },
  monthlySection: {
    marginTop: 24,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  monthlySectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1a1a1a',
    marginBottom: 4,
  },
  monthlySectionCount: {
    fontSize: 14,
    color: '#666',
    marginBottom: 16,
  },
  // Styles pour le bouton effacer les filtres
  clearFiltersContainer: {
    backgroundColor: '#fff',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  clearFiltersButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff5f5',
    paddingVertical: 10,
    paddingHorizontal: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fed7d7',
  },
  clearFiltersButtonText: {
    color: '#e74c3c',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 6,
  },
});

export default SearchScreen;