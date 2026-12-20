import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  ScrollView,
  Animated,
  Dimensions,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { useVehicles } from '../hooks/useVehicles';
import { useSearchLogOnResults } from '../utils/searchLog';
import { Vehicle, VehicleFilters } from '../types';
import VehicleCard from '../components/VehicleCard';
import { useLanguage } from '../contexts/LanguageContext';
import VehicleFiltersModal from '../components/VehicleFiltersModal';
import VehicleTypeModal from '../components/VehicleTypeModal';
import RentalModeModal from '../components/RentalModeModal';
import { fetchUnavailableVehicleIds } from '../services/availability';
import { LocationResult, useLocationSearch } from '../hooks/useLocationSearch';
import { loadRecentSearches, pushRecentSearch } from '../lib/recentSearches';
import { useCurrency } from '../hooks/useCurrency';
import DateGuestsSelector from '../components/DateGuestsSelector';
import { VehicleDateTimeSelector } from '../components/VehicleDateTimeSelector';
import MediaThumb from '../components/MediaThumb';
import { getVehicleCoverUrl, isVideoUrl } from '../utils/media';
import VehicleDateTimePickerModal from '../components/VehicleDateTimePickerModal';
import { useSearchDatesContext } from '../contexts/SearchDatesContext';
import { useAuth } from '../services/AuthContext';
import { safeGoBack } from '../utils/navigation';
import { VEHICLE_COLORS, TRAVELER_COLORS } from '../constants/colors';
import VehicleMapView from '../components/VehicleMapView';
import CurrencyBadge from '../components/CurrencyBadge';
import { VehicleType } from '../types';
import { resolvePreciseLocationFromDevice } from '../lib/geolocation';
import { TAB_BAR_SPACE, TAB_BAR_SPACE_STYLE } from '../navigation/floatingTabBar';
import { onTabScroll } from '../navigation/tabBarScroll';

const { width, height } = Dimensions.get('window');

const isSmallScreen = width < 360 || height < 640; // Écrans de 3.12 pouces et moins

const VehiclesScreen: React.FC = () => {
  const navigation = useNavigation();
  const { vehicles, loading, error, fetchVehicles, refetch } = useVehicles();
  const { t, language } = useLanguage();
  const dateLocale = language === 'en' ? 'en-US' : 'fr-FR';
  const getVehicleTypeLabel = (value: VehicleType) => t(`vehicles.type.${value}`);
  const { formatPrice, refreshCurrency } = useCurrency();
  const { dates: searchDates, setDates: saveSearchDates } = useSearchDatesContext();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [filters, setFilters] = useState<VehicleFilters>({});
  // Reporting : dernière recherche lancée, enregistrée (anonyme) quand ses résultats s'affichent.
  const lastVehicleSearchRef = useRef<VehicleFilters | null>(null);
  useSearchLogOnResults('vehicles', vehicles, loading, true, () => {
    const f = lastVehicleSearchRef.current ?? {};
    return {
      destination: f.locationName,
      checkIn: f.startDateTime || f.startDate,
      checkOut: f.endDateTime || f.endDate,
      filters: f as Record<string, unknown>,
    };
  });
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLocationName, setSelectedLocationName] = useState('');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [locationSearchQuery, setLocationSearchQuery] = useState('');
  const [locationSearchResults, setLocationSearchResults] = useState<LocationResult[]>([]);
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [shouldFocusInput, setShouldFocusInput] = useState(false);
  const locationInputRef = useRef<TextInput>(null);
  const { searchLocations, getPopularLocations } = useLocationSearch();
  const [startDate, setStartDate] = useState<string>(searchDates.checkIn || '');
  const [endDate, setEndDate] = useState<string>(searchDates.checkOut || '');
  const [startDateTime, setStartDateTime] = useState<string>('');
  const [endDateTime, setEndDateTime] = useState<string>('');
  const scrollY = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const searchToastOpacity = useRef(new Animated.Value(0)).current;
  const searchToastY = useRef(new Animated.Value(28)).current;
  const searchToastScale = useRef(new Animated.Value(0.92)).current;
  const radarPulse = useRef(new Animated.Value(0)).current;
  const [showSearchToast, setShowSearchToast] = useState(false);
  
  // AMÉLIORATION: États pour le nouveau design avec carte
  const [isMapView, setIsMapView] = useState(false); // Liste par défaut
  const [showDateTimePicker, setShowDateTimePicker] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [showVehicleTypeModal, setShowVehicleTypeModal] = useState(false);
  const [showRentalModeModal, setShowRentalModeModal] = useState(false);
  const [selectedVehicleGroup, setSelectedVehicleGroup] = useState<string[]>([]);
  const [filteredVehiclesForList, setFilteredVehiclesForList] = useState<Vehicle[]>([]);
  const [pendingVehicleForAvailability, setPendingVehicleForAvailability] = useState<Vehicle | null>(null);
  const [showAlternativeVehiclesModal, setShowAlternativeVehiclesModal] = useState(false);
  const [alternativeVehicles, setAlternativeVehicles] = useState<Vehicle[]>([]);
  
  // Fonction pour calculer la durée en heures
  const calculateRentalHours = (): number => {
    if (!startDateTime || !endDateTime) return 0;
    const start = new Date(startDateTime);
    const end = new Date(endDateTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
    const diffTime = end.getTime() - start.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60));
  };
  
  const rentalHours = calculateRentalHours();
  
  // Fonction pour formater la date/heure pour l'affichage
  const formatDateTime = (dateTime: string | null): string => {
    if (!dateTime) return '';
    const date = new Date(dateTime);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleDateString(dateLocale, { 
      weekday: 'short', 
      day: 'numeric', 
      month: 'short' 
    }) + ' · ' + date.toLocaleTimeString(dateLocale, { 
      hour: '2-digit', 
      minute: '2-digit' 
    });
  };

  // Recharger la devise à chaque focus (ex. depuis Réservations > Découvrir véhicules) pour afficher EUR si sélectionné
  useFocusEffect(
    React.useCallback(() => {
      refreshCurrency();
    }, [refreshCurrency])
  );

  // Réinitialiser la liste filtrée quand les véhicules changent
  useEffect(() => {
    if (selectedVehicleGroup.length === 0) {
      setFilteredVehiclesForList([]);
    }
  }, [vehicles, selectedVehicleGroup]);

  // Synchroniser avec le contexte quand il change
  useEffect(() => {
    // Ne synchroniser que si les dates sont explicitement définies (non vides)
    if (searchDates.checkIn !== undefined && searchDates.checkIn !== '' && searchDates.checkIn !== startDate) {
      setStartDate(searchDates.checkIn);
    } else if (searchDates.checkIn === undefined || searchDates.checkIn === '') {
      // Si la date n'est pas définie dans le contexte, la réinitialiser
      if (startDate !== '') {
        setStartDate('');
      }
    }
    if (searchDates.checkOut !== undefined && searchDates.checkOut !== '' && searchDates.checkOut !== endDate) {
      setEndDate(searchDates.checkOut);
    } else if (searchDates.checkOut === undefined || searchDates.checkOut === '') {
      // Si la date n'est pas définie dans le contexte, la réinitialiser
      if (endDate !== '') {
        setEndDate('');
      }
    }
  }, [searchDates.checkIn, searchDates.checkOut, startDate, endDate]);

  // Chargement initial au montage (sans filtres de dates)
  const hasLoadedOnceRef = useRef(false);
  
  useEffect(() => {
    // Charger une première fois au montage sans filtres de dates
    if (!hasLoadedOnceRef.current) {
      console.log(`🔄 [VehiclesScreen] Chargement initial (sans filtres de dates)`);
      fetchVehicles({});
      hasLoadedOnceRef.current = true;
    }
  }, [fetchVehicles]);

  // Animation de pulsation pour le bouton de retour aux résidences
  useEffect(() => {
    const pulseAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.15,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        }),
      ])
    );
    pulseAnimation.start();
    return () => pulseAnimation.stop();
  }, []);

  // Toast flottant de recherche — aucune incidence sur le layout
  useEffect(() => {
    let radarLoop: Animated.CompositeAnimation | null = null;
    if (loading) {
      setShowSearchToast(true);
      searchToastOpacity.setValue(0);
      searchToastY.setValue(28);
      searchToastScale.setValue(0.92);
      Animated.parallel([
        Animated.spring(searchToastY, {
          toValue: 0,
          friction: 7,
          tension: 80,
          useNativeDriver: true,
        }),
        Animated.spring(searchToastScale, {
          toValue: 1,
          friction: 7,
          tension: 80,
          useNativeDriver: true,
        }),
        Animated.timing(searchToastOpacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
      radarPulse.setValue(0);
      radarLoop = Animated.loop(
        Animated.timing(radarPulse, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: true,
        })
      );
      radarLoop.start();
    } else if (showSearchToast) {
      Animated.parallel([
        Animated.timing(searchToastOpacity, {
          toValue: 0,
          duration: 160,
          useNativeDriver: true,
        }),
        Animated.timing(searchToastY, {
          toValue: 16,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setShowSearchToast(false);
      });
    }
    return () => {
      radarLoop?.stop();
    };
  }, [loading]);

  const handleBackToProperties = () => {
    Alert.alert(
      t('vehicles.backToResidencesTitle'),
      t('vehicles.backToResidencesDesc'),
      [
        {
          text: t('common.cancel'),
          style: 'cancel',
        },
        {
          text: t('common.yes'),
          onPress: () => {
            (navigation as any).navigate('Home', { screen: 'HomeTab' });
          },
        },
      ]
    );
  };
  
  // SUPPRIMÉ: useEffect automatique qui causait des appels multiples
  // Les recherches se font maintenant uniquement via handleSearch(), handleDateTimeChange() ou handleDateGuestsChange()
  // Cela évite les appels redondants quand les dates changent

  const onRefresh = async () => {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  };

  const handleVehiclePress = async (vehicle: Vehicle) => {
    // Si les dates ne sont pas définies, ouvrir le modal de dates avec un message
    if (!startDateTime || !endDateTime) {
      setPendingVehicleForAvailability(vehicle);
      setShowDateTimePicker(true);
      return;
    }
    
    // Si les dates sont définies, vérifier la disponibilité
    try {
      // Réservations, blocages et cagnottes en cours
      let availabilityError: unknown = null;
      let isAvailable = false;
      try {
        const unavailable = await fetchUnavailableVehicleIds([vehicle.id], startDateTime, endDateTime);
        isAvailable = !unavailable.has(vehicle.id);
      } catch (e) {
        availabilityError = e;
      }
      
      if (availabilityError) {
        Alert.alert(t('common.error'), t('vehicles.availabilityCheckError'));
        return;
      }
      
      if (!isAvailable) {
        // Le véhicule n'est pas disponible, chercher des alternatives dans la même ville
        const vehicleCity = vehicle.location_name?.split(',')[0]?.trim() || vehicle.location_name;
        if (vehicleCity) {
          const alternatives = vehicles.filter(v => 
            v.id !== vehicle.id && 
            (v.location_name?.includes(vehicleCity) || v.location_name === vehicleCity)
          );
          if (alternatives.length > 0) {
            setAlternativeVehicles(alternatives);
            setShowAlternativeVehiclesModal(true);
            return;
          }
        }
        Alert.alert(
          t('vehicles.unavailable'),
          t('vehicles.unavailableDesc')
        );
        return;
      }
      
      // Le véhicule est disponible, naviguer vers la page de détails du véhicule
      // L'utilisateur pourra ensuite cliquer sur "Réserver" depuis cette page
      // Le modal est déjà fermé dans onConfirm, on peut naviguer directement
      navigation.navigate('VehicleDetails' as never, { vehicleId: vehicle.id } as never);
    } catch (error) {
      console.error('Erreur lors de la vérification de disponibilité:', error);
      Alert.alert(t('common.error'), t('vehicles.availabilityCheckError'));
    }
  };
  
  const handleAvailabilityCheckAfterDateSelection = async (start: string, end: string) => {
    if (!pendingVehicleForAvailability) {
      return;
    }
    
    const vehicle = pendingVehicleForAvailability;
    setPendingVehicleForAvailability(null);
    
    try {
      // Réservations, blocages et cagnottes en cours
      let availabilityError: unknown = null;
      let isAvailable = false;
      try {
        const unavailable = await fetchUnavailableVehicleIds([vehicle.id], start, end);
        isAvailable = !unavailable.has(vehicle.id);
      } catch (e) {
        availabilityError = e;
      }
      
      if (availabilityError) {
        Alert.alert(t('common.error'), t('vehicles.availabilityCheckError'));
        return;
      }
      
      if (!isAvailable) {
        // Le véhicule n'est pas disponible, chercher des alternatives dans la même ville
        const vehicleCity = vehicle.location_name?.split(',')[0]?.trim() || vehicle.location_name;
        if (vehicleCity) {
          const alternatives = vehicles.filter(v => 
            v.id !== vehicle.id && 
            (v.location_name?.includes(vehicleCity) || v.location_name === vehicleCity)
          );
          if (alternatives.length > 0) {
            setAlternativeVehicles(alternatives);
            setShowAlternativeVehiclesModal(true);
            return;
          }
        }
        Alert.alert(
          t('vehicles.unavailable'),
          t('vehicles.unavailableDesc')
        );
        return;
      }
      
      // Le véhicule est disponible, naviguer vers la page de détails du véhicule
      // L'utilisateur pourra ensuite cliquer sur "Réserver" depuis cette page
      // Le modal est déjà fermé dans onConfirm, on peut naviguer directement
      navigation.navigate('VehicleDetails' as never, { vehicleId: vehicle.id } as never);
    } catch (error) {
      console.error('Erreur lors de la vérification de disponibilité:', error);
      Alert.alert(t('common.error'), t('vehicles.availabilityCheckError'));
    }
  };

  const handleVehicleGroupPress = (vehicleIds: string[]) => {
    // Si on reclique sur le même groupe, fermer l'encart
    if (selectedVehicleGroup.length > 0 && 
        selectedVehicleGroup.length === vehicleIds.length &&
        selectedVehicleGroup.every(id => vehicleIds.includes(id))) {
      setSelectedVehicleGroup([]);
      setFilteredVehiclesForList([]);
      return;
    }
    
    // Afficher la liste horizontale avec les véhicules de ce groupe
    setSelectedVehicleGroup(vehicleIds);
    const groupVehicles = vehicles.filter(v => vehicleIds.includes(v.id));
    setFilteredVehiclesForList(groupVehicles);
  };

  const handleFilterChange = (newFilters: VehicleFilters) => {
    // Inclure les autres filtres existants
    const combinedFilters: VehicleFilters = {
      ...newFilters,
      search: searchQuery.trim() || undefined,
      locationName: selectedLocationName || newFilters.locationName,
    };
    
    // Inclure les dates si elles sont définies
    if (startDate && endDate) {
      combinedFilters.startDate = startDate;
      combinedFilters.endDate = endDate;
      combinedFilters.rentalType = undefined;
    }
    
    setFilters(combinedFilters);
    
    // Nettoyer et appeler fetchVehicles
    const cleanedFilters: VehicleFilters = Object.fromEntries(
      Object.entries(combinedFilters).filter(([_, value]) => {
        if (value === undefined || value === '') return false;
        if (Array.isArray(value) && value.length === 0) return false;
        return true;
      })
    ) as VehicleFilters;
    
    console.log(`🔄 [VehiclesScreen] Filtres modifiés depuis modal - Appel fetchVehicles:`, cleanedFilters);
    lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
  };

  const handleLocationSelect = (location: LocationResult) => {
    setSelectedLocationName(location.name);
    void pushRecentSearch(location.name);
    
    const isGeoOrMapPlace =
      Boolean(location.fromMap) ||
      String(location.id || '').startsWith('osm_') ||
      String(location.id || '').startsWith('geo_');
    const hasCoords =
      location.latitude != null &&
      location.longitude != null &&
      Number.isFinite(Number(location.latitude)) &&
      Number.isFinite(Number(location.longitude));

    if (hasCoords) {
      setUserLocation({
        lat: Number(location.latitude),
        lng: Number(location.longitude),
      });
    }

    const newFilters: VehicleFilters = {
      ...filters,
      locationName: location.name,
      locationId: undefined,
      search: searchQuery.trim() || undefined,
      centerLat: hasCoords ? Number(location.latitude) : undefined,
      centerLng: hasCoords ? Number(location.longitude) : undefined,
      radiusKm:
        isGeoOrMapPlace && hasCoords
          ? filters.radiusKm && filters.radiusKm > 0
            ? filters.radiusKm
            : 12
          : filters.radiusKm,
    };
    
    // Inclure les dates si elles sont définies
    if (startDate && endDate) {
      newFilters.startDate = startDate;
      newFilters.endDate = endDate;
      newFilters.rentalType = undefined;
    }
    
    setFilters(newFilters);
    setShowSearchModal(false);
    setLocationSearchQuery('');
    setLocationSearchResults([]);
    
    // Nettoyer et appeler fetchVehicles
    const cleanedFilters: VehicleFilters = Object.fromEntries(
      Object.entries(newFilters).filter(([_, value]) => {
        if (value === undefined || value === '') return false;
        if (Array.isArray(value) && value.length === 0) return false;
        return true;
      })
    ) as VehicleFilters;
    
    console.log(`🔄 [VehiclesScreen] Localisation sélectionnée - Appel fetchVehicles:`, cleanedFilters);
    lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
  };

  const handleGeolocate = async () => {
    try {
      setGeoLoading(true);
      const result = await resolvePreciseLocationFromDevice();
      const matched = result.matchedLocation;
      const label = matched?.name || result.addressLabel;
      if (!label?.trim()) {
        Alert.alert(t('search.location'), t('search.nearMeFailed'));
        return;
      }
      const type =
        matched?.type === 'neighborhood' ||
        matched?.type === 'commune' ||
        matched?.type === 'city'
          ? matched.type
          : 'city';
      handleLocationSelect({
        id: matched?.id
          ? `geo_${matched.id}`
          : `geo_${result.coords.latitude}_${result.coords.longitude}`,
        name: label.trim(),
        type,
        latitude: result.coords.latitude,
        longitude: result.coords.longitude,
        fromMap: true,
      });
    } catch (e) {
      Alert.alert(
        t('search.location'),
        e instanceof Error
          ? e.message
          : t('search.gpsPermission'),
      );
    } finally {
      setGeoLoading(false);
    }
  };

  // Charger les villes populaires / historiques quand la modal s'ouvre
  useEffect(() => {
    if (showSearchModal && locationSearchQuery.length === 0) {
      setIsSearchingLocation(true);
      (async () => {
        try {
          const [recents, popular] = await Promise.all([
            loadRecentSearches(),
            getPopularLocations(),
          ]);
          const recentAsResults: LocationResult[] = recents.slice(0, 6).map((name, i) => ({
            id: `recent_${i}_${name}`,
            name,
            type: 'city' as const,
          }));
          const merged: LocationResult[] = [...recentAsResults];
          for (const p of popular) {
            if (!merged.some((m) => m.name.toLowerCase() === p.name.toLowerCase())) {
              merged.push(p);
            }
          }
          setLocationSearchResults(merged.slice(0, 12));
        } catch {
          setLocationSearchResults([]);
        } finally {
          setIsSearchingLocation(false);
        }
      })();
      
      // Délai avant de focuser pour éviter le conflit avec la barre de statut
      setTimeout(() => {
        setShouldFocusInput(true);
        locationInputRef.current?.focus();
      }, 300);
    } else if (!showSearchModal) {
      setShouldFocusInput(false);
    }
  }, [showSearchModal]); // Seulement quand la modal s'ouvre

  // Recherche de localisation en temps réel
  useEffect(() => {
    if (!showSearchModal) {
      return;
    }

    let timeoutId: NodeJS.Timeout;

    if (locationSearchQuery.length >= 2) {
      setIsSearchingLocation(true);
      timeoutId = setTimeout(async () => {
        try {
          const results = await searchLocations(locationSearchQuery);
          setLocationSearchResults(results);
        } catch (error) {
          console.error('Erreur recherche localisation:', error);
          setLocationSearchResults([]);
        } finally {
          setIsSearchingLocation(false);
        }
      }, 300);
    } else if (locationSearchQuery.length === 0) {
      // Recharger historiques + populaires si le champ est vidé
      setIsSearchingLocation(true);
      (async () => {
        try {
          const [recents, popular] = await Promise.all([
            loadRecentSearches(),
            getPopularLocations(),
          ]);
          const recentAsResults: LocationResult[] = recents.slice(0, 6).map((name, i) => ({
            id: `recent_${i}_${name}`,
            name,
            type: 'city' as const,
          }));
          const merged: LocationResult[] = [...recentAsResults];
          for (const p of popular) {
            if (!merged.some((m) => m.name.toLowerCase() === p.name.toLowerCase())) {
              merged.push(p);
            }
          }
          setLocationSearchResults(merged.slice(0, 12));
        } catch {
          setLocationSearchResults([]);
        } finally {
          setIsSearchingLocation(false);
        }
      })();
    } else {
      setLocationSearchResults([]);
      setIsSearchingLocation(false);
    }

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [locationSearchQuery]); // Seulement quand la requête change

  // Réinitialiser quand la modal se ferme
  useEffect(() => {
    if (!showSearchModal) {
      setLocationSearchQuery('');
      setLocationSearchResults([]);
      setIsSearchingLocation(false);
    }
  }, [showSearchModal]);

  const handleSearch = () => {
    console.log(`🔍 [VehiclesScreen] handleSearch - État actuel:`, {
      startDate,
      endDate,
      startDateTime,
      endDateTime,
      searchQuery,
      selectedLocationName,
      filtersKeys: Object.keys(filters)
    });
    
    // Essayer d'obtenir les dates depuis startDate/endDate ou depuis startDateTime/endDateTime
    let finalStartDate = startDate;
    let finalEndDate = endDate;
    
    // Si les dates simples sont vides mais qu'on a des datetime, extraire les dates
    if ((!finalStartDate || finalStartDate === '') && startDateTime) {
      finalStartDate = startDateTime.split('T')[0];
    }
    if ((!finalEndDate || finalEndDate === '') && endDateTime) {
      finalEndDate = endDateTime.split('T')[0];
    }
    
    const hasBothDates = finalStartDate !== '' && finalEndDate !== '';
    console.log(`🔍 [VehiclesScreen] handleSearch - hasBothDates:`, hasBothDates, `finalStartDate: "${finalStartDate}"`, `finalEndDate: "${finalEndDate}"`);
    
    // Construire les filtres en incluant TOUJOURS les dates si elles sont définies
    const searchFilters: VehicleFilters = {
      ...filters,
      search: searchQuery.trim() || undefined,
      // Si on a une localisation sélectionnée, utiliser son nom pour la recherche hiérarchique
      locationName: selectedLocationName || filters.locationName,
    };
    
    // IMPORTANT: Toujours inclure les dates si elles sont définies, même si on a d'autres filtres
    if (hasBothDates) {
      searchFilters.startDate = finalStartDate;
      searchFilters.endDate = finalEndDate;
      searchFilters.rentalType = undefined; // Toujours utiliser la recherche par jour pour les recherches avec dates
      console.log(`✅ [VehiclesScreen] handleSearch - Dates ajoutées aux filtres:`, finalStartDate, finalEndDate);
    } else {
      console.log(`⚠️ [VehiclesScreen] handleSearch - Dates non ajoutées (hasBothDates=false)`);
    }
    
    console.log(`🔍 [VehiclesScreen] handleSearch - searchFilters avant nettoyage:`, searchFilters);
    
    // Nettoyer les filtres undefined (mais préserver les dates si elles sont définies)
    const cleanedFilters: VehicleFilters = Object.fromEntries(
      Object.entries(searchFilters).filter(([key, value]) => {
        if (value === undefined || value === '') {
          console.log(`🗑️ [VehiclesScreen] handleSearch - Filtre "${key}" supprimé (valeur: ${value})`);
          return false;
        }
        if (Array.isArray(value) && value.length === 0) {
          console.log(`🗑️ [VehiclesScreen] handleSearch - Filtre "${key}" supprimé (tableau vide)`);
          return false;
        }
        return true;
      })
    ) as VehicleFilters;
    
    console.log(`🔍 [VehiclesScreen] handleSearch - cleanedFilters après nettoyage:`, cleanedFilters);
    
    // Ne pas appeler fetchVehicles si tous les filtres sont vides (sauf si on a des dates)
    const hasAnyFilters = Object.keys(cleanedFilters).length > 0;
    if (!hasAnyFilters) {
      console.log(`⏭️ [VehiclesScreen] handleSearch - Appel fetchVehicles ignoré - tous les filtres sont vides`);
      return;
    }
    
    console.log(`🔄 [VehiclesScreen] handleSearch - Appel fetchVehicles avec filtres:`, cleanedFilters);
    lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
  };

  const handleDateTimeChange = (start: string, end: string, vehicleRentalDays?: number) => {
    console.log(`🕐 [VehiclesScreen] handleDateTimeChange - REÇU:`, {
      start,
      end,
      startDate: start.split('T')[0],
      startTime: start.split('T')[1],
      startHours: new Date(start).getHours(),
      startMinutes: new Date(start).getMinutes(),
      endDate: end.split('T')[0],
      endTime: end.split('T')[1],
      endHours: new Date(end).getHours(),
      endMinutes: new Date(end).getMinutes(),
    });
    
    setStartDateTime(start);
    setEndDateTime(end);
    // Extraire aussi les dates pour compatibilité
    const newStartDate = start.split('T')[0];
    const newEndDate = end.split('T')[0];
    setStartDate(newStartDate);
    setEndDate(newEndDate);
    
    console.log(`✅ [VehiclesScreen] handleDateTimeChange - États mis à jour:`, {
      startDateTime: start,
      endDateTime: end,
      startDate: newStartDate,
      endDate: newEndDate,
    });
    
    // Sauvegarder les dates ET les heures dans le contexte pour qu'elles soient disponibles dans VehicleBookingScreen
    saveSearchDates({
      checkIn: newStartDate,
      checkOut: newEndDate,
      checkInDateTime: start,
      checkOutDateTime: end,
      vehicleRentalDays,
      adults: 1,
      children: 0,
      babies: 0,
    });
    
    console.log(`💾 [VehiclesScreen] Dates et heures sauvegardées dans contexte:`, {
      checkIn: newStartDate,
      checkOut: newEndDate,
      checkInDateTime: start,
      checkOutDateTime: end,
    });
    
    // Appeler fetchVehicles automatiquement si les deux dates sont définies
    if (newStartDate && newEndDate) {
      const searchFilters: VehicleFilters = {
        ...filters,
        search: searchQuery.trim() || undefined,
        locationName: selectedLocationName || filters.locationName,
        startDate: newStartDate,
        endDate: newEndDate,
        rentalType: undefined,
      };
      
      // Nettoyer les filtres undefined
      const cleanedFilters: VehicleFilters = Object.fromEntries(
        Object.entries(searchFilters).filter(([_, value]) => {
          if (value === undefined || value === '') return false;
          if (Array.isArray(value) && value.length === 0) return false;
          return true;
        })
      ) as VehicleFilters;
      
      console.log(`🔄 [VehiclesScreen] handleDateTimeChange - Appel fetchVehicles avec dates:`, cleanedFilters);
      lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
    }
  };

  const handleDateGuestsChange = (dates: { checkIn?: string; checkOut?: string }, guests: { adults: number; children: number; babies: number }) => {
    // Pour les véhicules, on utilise seulement les dates (pas les voyageurs)
    const newStartDate = dates.checkIn || '';
    const newEndDate = dates.checkOut || '';
    setStartDate(newStartDate);
    setEndDate(newEndDate);
    
    // Sauvegarder les dates dans le contexte
    saveSearchDates({
      checkIn: dates.checkIn,
      checkOut: dates.checkOut,
      adults: guests.adults,
      children: guests.children,
      babies: guests.babies,
    });
    
    // Appeler fetchVehicles automatiquement si les deux dates sont définies
    if (newStartDate && newEndDate) {
      const searchFilters: VehicleFilters = {
        ...filters,
        search: searchQuery.trim() || undefined,
        locationName: selectedLocationName || filters.locationName,
        startDate: newStartDate,
        endDate: newEndDate,
        rentalType: undefined,
      };
      
      // Nettoyer les filtres undefined
      const cleanedFilters: VehicleFilters = Object.fromEntries(
        Object.entries(searchFilters).filter(([_, value]) => {
          if (value === undefined || value === '') return false;
          if (Array.isArray(value) && value.length === 0) return false;
          return true;
        })
      ) as VehicleFilters;
      
      console.log(`🔄 [VehiclesScreen] handleDateGuestsChange - Appel fetchVehicles avec dates:`, cleanedFilters);
      lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
    }
  };

  const handleResetFilters = () => {
    // Réinitialiser tous les filtres
    setFilters({});
    setSearchQuery('');
    setSelectedLocationName('');
    setStartDate('');
    setEndDate('');
    setStartDateTime('');
    setEndDateTime('');
    
    // Afficher tous les véhicules (sans filtres)
    console.log(`🔄 [VehiclesScreen] handleResetFilters - Réinitialisation et affichage de tous les véhicules`);
    fetchVehicles({});
  };

  const removeFilter = (filterKey: keyof VehicleFilters) => {
    const newFilters = { ...filters };
    delete newFilters[filterKey];
    
    if (filterKey === 'locationId' || filterKey === 'locationName') {
      setSelectedLocationName('');
      newFilters.locationName = undefined;
      newFilters.locationId = undefined;
    }
    
    // Inclure les autres filtres
    newFilters.search = searchQuery.trim() || undefined;
    
    // Inclure les dates si elles sont définies
    if (startDate && endDate) {
      newFilters.startDate = startDate;
      newFilters.endDate = endDate;
      newFilters.rentalType = undefined;
    }
    
    setFilters(newFilters);
    
    // Nettoyer et appeler fetchVehicles
    const cleanedFilters: VehicleFilters = Object.fromEntries(
      Object.entries(newFilters).filter(([_, value]) => {
        if (value === undefined || value === '') return false;
        if (Array.isArray(value) && value.length === 0) return false;
        return true;
      })
    ) as VehicleFilters;
    
    console.log(`🔄 [VehiclesScreen] Filtre "${filterKey}" supprimé - Appel fetchVehicles:`, cleanedFilters);
    lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
  };

  const getActiveFiltersCount = () => {
    let count = 0;
    if (filters.vehicleType) count++;
    if (filters.brand) count++;
    if (filters.transmission) count++;
    if (filters.fuelType) count++;
    if (filters.seats) count++;
    if (filters.priceMin) count++;
    if (filters.priceMax) count++;
    if (filters.locationId || filters.locationName) count++;
    if (filters.features && filters.features.length > 0) count++;
    if (filters.search) count++;
    if (filters.startDate) count++;
    if (filters.endDate) count++;
    if (filters.autoBooking !== undefined) count++;
    if (filters.rentalType) count++;
    if (filters.withDriver !== undefined) count++;
    if (filters.locationType) count++;
    return count;
  };

  const getTransmissionLabel = (transmission: string | null) => {
    if (!transmission) return '';
    return transmission === 'automatic'
      ? t('vehicles.transmission.auto')
      : t('vehicles.transmission.manual');
  };

  const getFuelLabel = (fuel: string | null) => {
    if (!fuel) return '';
    const key = `vehicles.fuel.${fuel}`;
    const label = t(key);
    return label === key ? fuel : label;
  };

  const headerOpacity = scrollY.interpolate({
    inputRange: [0, 80],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const searchTranslateY = scrollY.interpolate({
    inputRange: [0, 100],
    outputRange: [0, -60],
    extrapolate: 'clamp',
  });

  const renderVehicle = ({ item }: { item: Vehicle }) => (
    <VehicleCard
      vehicle={item}
      onPress={handleVehiclePress}
      variant="list"
    />
  );

  const renderEmptyState = () => (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}>
        <Ionicons name="car-outline" size={80} color="#cbd5e1" />
      </View>
      <Text style={styles.emptyTitle}>{t('vehicles.empty')}</Text>
      <Text style={styles.emptyText}>
        {t('vehicles.emptyHint')}
      </Text>
      {getActiveFiltersCount() > 0 && (
        <TouchableOpacity style={styles.resetBtn} onPress={handleResetFilters}>
          <Text style={styles.resetBtnText}>{t('common.reset')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  const searchPlaceLabel = selectedLocationName
    ? selectedLocationName.split(',')[0].trim()
    : null;

  return (
    <View style={styles.newContainer}>
      {/* Toast flottant + flou arrière-plan — zéro décalage de page */}
      {showSearchToast && (
        <>
          <Animated.View
            pointerEvents="auto"
            style={[styles.searchBlurWrap, { opacity: searchToastOpacity }]}
          >
            <BlurView
              intensity={38}
              tint="dark"
              experimentalBlurMethod="dimezisBlurView"
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.searchBlurDim} />
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.searchToastWrap,
              {
                bottom: Math.max(insets.bottom, 12) + 88,
                opacity: searchToastOpacity,
                transform: [
                  { translateY: searchToastY },
                  { scale: searchToastScale },
                ],
              },
            ]}
          >
            <View style={styles.searchToast}>
              <View style={styles.searchToastIconWrap}>
                <Animated.View
                  style={[
                    styles.searchToastRadar,
                    {
                      opacity: radarPulse.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.55, 0],
                      }),
                      transform: [
                        {
                          scale: radarPulse.interpolate({
                            inputRange: [0, 1],
                            outputRange: [1, 2.1],
                          }),
                        },
                      ],
                    },
                  ]}
                />
                <Ionicons name="car-sport" size={18} color="#fff" />
              </View>
              <View style={styles.searchToastTextCol}>
                <Text style={styles.searchToastTitle} numberOfLines={1}>
                  {searchPlaceLabel
                    ? t('vehicles.scanAround', { place: searchPlaceLabel })
                    : t('vehicles.scanVehicles')}
                </Text>
                <Text style={styles.searchToastSub}>{t('vehicles.scanSubtitle')}</Text>
              </View>
              <View style={styles.searchToastDots}>
                {[0, 1, 2].map((i) => (
                  <Animated.View
                    key={i}
                    style={[
                      styles.searchToastDot,
                      {
                        opacity: radarPulse.interpolate({
                          inputRange: [0, 0.35, 0.7, 1],
                          outputRange:
                            i === 0
                              ? [1, 0.35, 0.35, 1]
                              : i === 1
                                ? [0.35, 1, 0.35, 0.35]
                                : [0.35, 0.35, 1, 0.35],
                        }),
                      },
                    ]}
                  />
                ))}
              </View>
            </View>
          </Animated.View>
        </>
      )}
      {/* Carte en arrière-plan (seulement en mode carte) */}
      {isMapView && (
        <View style={styles.mapContainer}>
          <VehicleMapView
            vehicles={vehicles}
            onVehiclePress={(vehicleId) => {
              const vehicle = vehicles.find(v => v.id === vehicleId);
              if (vehicle) handleVehiclePress(vehicle);
            }}
            onVehicleGroupPress={handleVehicleGroupPress}
            userLocation={userLocation}
          />
        </View>
      )}
      
      {/* Bouton flottant animé pour revenir aux résidences meublées - au milieu du côté droit */}
      <Animated.View
        style={[
          styles.backToPropertiesButton,
          {
            transform: [{ scale: pulseAnim }],
          },
        ]}
      >
        <TouchableOpacity
          style={styles.backToPropertiesButtonInner}
          onPress={handleBackToProperties}
          activeOpacity={0.8}
        >
          <Ionicons name="home" size={20} color="#fff" />
        </TouchableOpacity>
      </Animated.View>

      {/* Header et filtres - intégrés dans le flux normal en mode liste, overlay en mode carte */}
      <SafeAreaView style={isMapView ? styles.overlayContainer : styles.headerContainer} edges={['top']}>
        {/* Header avec position et dates/heures */}
        <View style={[styles.topHeaderBar, isMapView && styles.topHeaderBarTransparent]}>
          <TouchableOpacity
            style={[styles.headerBackButton, isMapView && styles.headerBackButtonMap]}
            onPress={() => safeGoBack(navigation)}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={24} color="#333" />
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.locationSection, isMapView && styles.locationSectionMap]}
            onPress={() => setShowSearchModal(true)}
            activeOpacity={0.7}
          >
            <Ionicons name="location" size={18} color={TRAVELER_COLORS.primary} />
            <View style={styles.locationTextContainer}>
              <Text style={styles.locationText} numberOfLines={1}>
                {selectedLocationName ? selectedLocationName.split(',')[0] || selectedLocationName : t('search.location')}
              </Text>
              <Text style={styles.locationSubtext} numberOfLines={1}>
                {selectedLocationName && selectedLocationName.includes(',')
                  ? selectedLocationName.split(',').slice(1).join(',').trim() || selectedLocationName
                  : selectedLocationName || t('vehicles.selectPlace')}
              </Text>
            </View>
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.dateTimeSection, isMapView && styles.dateTimeSectionMap]}
            onPress={() => setShowDateTimePicker(true)}
            activeOpacity={0.7}
          >
            <Ionicons name="calendar-outline" size={18} color={TRAVELER_COLORS.primary} />
            <View style={styles.dateTimeTextContainer}>
              {startDateTime && endDateTime ? (
                <>
                  <Text style={styles.dateTimeText}>
                    {(() => {
                      const startDate = new Date(startDateTime);
                      const dateStr = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate())).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' });
                      const timeStr = `${String(startDate.getUTCHours()).padStart(2, '0')}:${String(startDate.getUTCMinutes()).padStart(2, '0')}`;
                      console.log(`📅 [VehiclesScreen] Affichage début: ${dateStr} ${timeStr} (startDateTime: ${startDateTime})`);
                      return `${dateStr} ${timeStr}`;
                    })()}
                  </Text>
                  <Text style={styles.dateTimeText}>
                    {(() => {
                      const endDate = new Date(endDateTime);
                      const dateStr = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate())).toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' });
                      const timeStr = `${String(endDate.getUTCHours()).padStart(2, '0')}:${String(endDate.getUTCMinutes()).padStart(2, '0')}`;
                      console.log(`📅 [VehiclesScreen] Affichage fin: ${dateStr} ${timeStr} (endDateTime: ${endDateTime})`);
                      return `${dateStr} ${timeStr}`;
                    })()}
                  </Text>
                </>
              ) : (
                <Text style={styles.dateTimePlaceholder}>{t('vehicles.when')}</Text>
              )}
            </View>
          </TouchableOpacity>
          <View style={styles.currencyBadgeWrapper}>
            <CurrencyBadge />
          </View>
        </View>
        
        {/* Barre de filtres en haut */}
        <View style={[styles.filtersBar, isMapView && styles.filtersBarTransparent]}>
          <ScrollView 
            horizontal 
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filtersBarContent}
          >
            {/* Type de véhicule */}
            <TouchableOpacity
              style={styles.filterButton}
              onPress={() => setShowVehicleTypeModal(true)}
            >
              <Text style={styles.filterButtonText}>
                {filters.vehicleType 
                  ? getVehicleTypeLabel(filters.vehicleType)
                  : t('vehicles.vehicleType')}
              </Text>
              <Ionicons name="chevron-down" size={16} color={TRAVELER_COLORS.primary} />
            </TouchableOpacity>
            
            {/* Mode de location */}
            <TouchableOpacity
              style={styles.filterButton}
              onPress={() => setShowRentalModeModal(true)}
            >
              <Text style={styles.filterButtonText}>
                {filters.autoBooking === true 
                  ? t('vehicles.autoBooking')
                  : filters.autoBooking === false
                  ? t('vehicles.onDemand')
                  : t('vehicles.rentalMode')}
              </Text>
              <Ionicons name="chevron-down" size={16} color={TRAVELER_COLORS.primary} />
            </TouchableOpacity>
            
            {/* Plus de filtres */}
            <TouchableOpacity
              style={styles.filterButton}
              onPress={() => setShowFilters(true)}
            >
              <Ionicons name="options-outline" size={18} color={TRAVELER_COLORS.primary} />
              <Text style={styles.filterButtonText}>{t('vehicles.moreFilters')}</Text>
              {getActiveFiltersCount() > 0 && (
                <View style={styles.filterDot}>
                  <View style={styles.filterDotInner} />
                </View>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
        {/* Bouton Ajouter un véhicule visible aussi en mode carte (toujours accessible connecté ou non) */}
        {isMapView && (
          <TouchableOpacity
            style={styles.addVehicleBtnMap}
            onPress={() => {
              if (user) {
                (navigation as any).navigate('AddVehicle');
              } else {
                (navigation as any).navigate('Auth');
              }
            }}
            activeOpacity={0.9}
          >
            <Ionicons name="car-sport" size={18} color="#fff" />
            <Text style={styles.addVehicleBtnText}>{t('vehicles.addVehicle')}</Text>
          </TouchableOpacity>
        )}
      </SafeAreaView>
      
      {/* Bouton Liste en bas à gauche (si vue carte) */}
      {isMapView && (
        <TouchableOpacity
          style={[
            styles.listButton,
            filteredVehiclesForList.length > 0 && styles.listButtonWithBottomSheet
          ]}
          onPress={() => {
            // Fermer l'encart quand on passe en mode liste
            setSelectedVehicleGroup([]);
            setFilteredVehiclesForList([]);
            console.log(`🔄 [VehiclesScreen] Switch vers mode liste - Filtres conservés:`, filters);
            setIsMapView(false);
          }}
        >
          <Ionicons name="list" size={20} color="#fff" />
          <Text style={styles.listButtonText}>{t('search.list')}</Text>
        </TouchableOpacity>
      )}
      
      {/* Bouton Carte flottant (si vue liste) */}
      {!isMapView && (
        <TouchableOpacity
          style={[
            styles.mapButton,
            filteredVehiclesForList.length > 0 && styles.mapButtonWithBottomSheet
          ]}
          onPress={() => {
            // Fermer l'encart quand on passe en mode carte
            setSelectedVehicleGroup([]);
            setFilteredVehiclesForList([]);
            console.log(`🔄 [VehiclesScreen] Switch vers mode carte - Filtres conservés:`, filters);
            console.log(`🔄 [VehiclesScreen] Nombre de véhicules filtrés:`, vehicles.length);
            setIsMapView(true);
          }}
        >
          <Ionicons name="map" size={20} color="#fff" />
          <Text style={styles.mapButtonText}>{t('search.map')}</Text>
        </TouchableOpacity>
      )}

      {/* Liste des véhicules (seulement si pas en vue carte) */}
      {!isMapView && (
        <FlatList
          data={vehicles}
          renderItem={renderVehicle}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={loading ? null : renderEmptyState()}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[TRAVELER_COLORS.primary]}
              tintColor={TRAVELER_COLORS.primary}
            />
          }
          showsVerticalScrollIndicator={false}
          style={styles.flatList}
          ListHeaderComponent={
            <View style={styles.listHeader}>
            {/* Section contenu */}
            <View style={styles.contentSection}>
              {/* En-tête avec titre */}
              <View style={styles.contentHeader}>
                <View style={styles.contentHeaderLeft}>
                  <Text style={styles.contentTitle}>{t('vehicles.available')}</Text>
                  <Text style={styles.contentSubtitle}>
                    {t('vehicles.availableSubtitle')}
                  </Text>
                </View>
                {(getActiveFiltersCount() > 0 || startDate || endDate) && (
                  <TouchableOpacity
                    style={styles.resetAllBtn}
                    onPress={handleResetFilters}
                  >
                    <Ionicons name="refresh-outline" size={16} color="#2563eb" />
                    <Text style={styles.resetAllBtnText}>{t('vehicles.resetAll')}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.addVehicleBtn}
                  onPress={() => {
                    if (user) {
                      (navigation as any).navigate('AddVehicle');
                    } else {
                      (navigation as any).navigate('Auth');
                    }
                  }}
                  activeOpacity={0.9}
                >
                  <Ionicons name="car-sport" size={18} color="#fff" />
                  <Text style={styles.addVehicleBtnText}>{t('vehicles.addVehicle')}</Text>
                </TouchableOpacity>
              </View>

              {/* Filtres actifs */}
              {getActiveFiltersCount() > 0 && (
                <View style={styles.filtersRow}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filtersContent}
                  >
                    {filters.vehicleType && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>{getVehicleTypeLabel(filters.vehicleType)}</Text>
                        <TouchableOpacity onPress={() => removeFilter('vehicleType')}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {filters.transmission && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>
                          {getTransmissionLabel(filters.transmission)}
                        </Text>
                        <TouchableOpacity onPress={() => removeFilter('transmission')}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {filters.fuelType && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>
                          {getFuelLabel(filters.fuelType)}
                        </Text>
                        <TouchableOpacity onPress={() => removeFilter('fuelType')}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {filters.seats && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>{t('vehicles.seatsPlus', { count: String(filters.seats) })}</Text>
                        <TouchableOpacity onPress={() => removeFilter('seats')}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {(filters.priceMin || filters.priceMax) && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>
                          {formatPrice(filters.priceMin || 0)} - {formatPrice(filters.priceMax || 999999)}
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            const newFilters = { ...filters };
                            delete newFilters.priceMin;
                            delete newFilters.priceMax;
                            
                            // Inclure les autres filtres
                            newFilters.search = searchQuery.trim() || undefined;
                            newFilters.locationName = selectedLocationName || filters.locationName;
                            
                            // Inclure les dates si elles sont définies
                            if (startDate && endDate) {
                              newFilters.startDate = startDate;
                              newFilters.endDate = endDate;
                              newFilters.rentalType = undefined;
                            }
                            
                            setFilters(newFilters);
                            
                            // Nettoyer et appeler fetchVehicles
                            const cleanedFilters: VehicleFilters = Object.fromEntries(
                              Object.entries(newFilters).filter(([_, value]) => {
                                if (value === undefined || value === '') return false;
                                if (Array.isArray(value) && value.length === 0) return false;
                                return true;
                              })
                            ) as VehicleFilters;
                            
                            console.log(`🔄 [VehiclesScreen] Filtre prix supprimé - Appel fetchVehicles:`, cleanedFilters);
                            lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
                          }}
                        >
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {(filters.locationId || filters.locationName) && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText} numberOfLines={1}>
                          {selectedLocationName || filters.locationName || t('vehicles.place')}
                        </Text>
                        <TouchableOpacity onPress={() => {
                          removeFilter('locationId');
                          removeFilter('locationName');
                          setSelectedLocationName('');
                        }}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {filters.search && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>"{filters.search}"</Text>
                        <TouchableOpacity
                          onPress={() => {
                            setSearchQuery('');
                            removeFilter('search');
                          }}
                        >
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {(filters.startDate || filters.endDate) && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText} numberOfLines={1}>
                          {filters.startDate && filters.endDate
                            ? `${new Date(filters.startDate).toLocaleDateString(dateLocale, { day: '2-digit', month: 'short' })} - ${new Date(filters.endDate).toLocaleDateString(dateLocale, { day: '2-digit', month: 'short' })}`
                            : filters.startDate
                            ? t('vehicles.fromDate', { date: new Date(filters.startDate).toLocaleDateString(dateLocale, { day: '2-digit', month: 'short' }) })
                            : filters.endDate
                            ? t('vehicles.untilDate', { date: new Date(filters.endDate).toLocaleDateString(dateLocale, { day: '2-digit', month: 'short' }) })
                            : ''}
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            const newFilters = { ...filters };
                            delete newFilters.startDate;
                            delete newFilters.endDate;
                            
                            // Réinitialiser aussi les dates locales
                            setStartDate('');
                            setEndDate('');
                            setStartDateTime('');
                            setEndDateTime('');
                            
                            // Inclure les autres filtres
                            newFilters.search = searchQuery.trim() || undefined;
                            newFilters.locationName = selectedLocationName || filters.locationName;
                            
                            setFilters(newFilters);
                            
                            // Nettoyer et appeler fetchVehicles
                            const cleanedFilters: VehicleFilters = Object.fromEntries(
                              Object.entries(newFilters).filter(([_, value]) => {
                                if (value === undefined || value === '') return false;
                                if (Array.isArray(value) && value.length === 0) return false;
                                return true;
                              })
                            ) as VehicleFilters;
                            
                            console.log(`🔄 [VehiclesScreen] Filtre dates supprimé - Appel fetchVehicles:`, cleanedFilters);
                            lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
                          }}
                        >
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {filters.withDriver !== undefined && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>
                          {filters.withDriver ? t('vehicles.withDriver') : t('vehicles.withoutDriver')}
                        </Text>
                        <TouchableOpacity onPress={() => removeFilter('withDriver')}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {filters.locationType && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>
                          {filters.locationType === 'intra_ville' ? t('vehicles.intraCityOnly') : t('vehicles.offersOutOfTown')}
                        </Text>
                        <TouchableOpacity onPress={() => removeFilter('locationType')}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                    {filters.features && filters.features.length > 0 && (
                      <View style={styles.chip}>
                        <Text style={styles.chipText}>
                          {t(filters.features.length > 1 ? 'vehicles.featuresCount_other' : 'vehicles.featuresCount_one', { count: String(filters.features.length) })}
                        </Text>
                        <TouchableOpacity onPress={() => removeFilter('features')}>
                          <Ionicons name="close" size={12} color="#2563eb" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </ScrollView>
                </View>
              )}

              {/* Nombre de résultats */}
              {vehicles && vehicles.length > 0 && (
                <View style={styles.resultsRow}>
                  <View style={styles.resultsCount}>
                    <Text style={styles.resultsCountText}>
                      {t(vehicles.length > 1 ? 'vehicles.availableCount_other' : 'vehicles.availableCount_one', { count: String(vehicles.length) })}
                    </Text>
                  </View>
                </View>
              )}
            </View>

            {error && (
              <View style={styles.error}>
                <Ionicons name="alert-circle" size={18} color="#ef4444" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
            </View>
          }
        />
      )}

      {/* Modal localisation — bottom sheet */}
      <Modal
        visible={showSearchModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSearchModal(false)}
        statusBarTranslucent
      >
        <View style={styles.searchModalRoot}>
          <TouchableOpacity
            style={styles.searchModalDim}
            activeOpacity={1}
            onPress={() => setShowSearchModal(false)}
          />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.searchModalSheetWrap}
          >
            <View
              style={[
                styles.searchModalSheet,
                { paddingBottom: Math.max(insets.bottom, 12) },
              ]}
            >
              <View style={styles.searchModalHandleRow}>
                <View style={styles.searchModalHandle} />
              </View>

              <View style={styles.searchModalHeader}>
                <View style={styles.searchModalHeaderLeft}>
                  <Ionicons name="location" size={22} color={VEHICLE_COLORS.primary} />
                  <Text style={styles.searchModalTitle} numberOfLines={1}>
                    {t('vehicles.chooseLocation')}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowSearchModal(false)}
                  style={styles.closeBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={22} color="#0f172a" />
                </TouchableOpacity>
              </View>

              <View style={styles.locationSearchContainer}>
                <Ionicons name="search" size={20} color="#64748b" style={styles.locationSearchIcon} />
                <TextInput
                  ref={locationInputRef}
                  style={styles.locationSearchInput}
                  placeholder={t('search.cityPlaceholder')}
                  placeholderTextColor="#94a3b8"
                  value={locationSearchQuery}
                  onChangeText={setLocationSearchQuery}
                  autoFocus={shouldFocusInput}
                  returnKeyType="search"
                  blurOnSubmit={false}
                />
                {isSearchingLocation && (
                  <ActivityIndicator
                    size="small"
                    color={VEHICLE_COLORS.primary}
                    style={styles.locationSearchLoader}
                  />
                )}
                {locationSearchQuery.length > 0 && (
                  <TouchableOpacity
                    onPress={() => setLocationSearchQuery('')}
                    style={styles.locationSearchClear}
                  >
                    <Ionicons name="close-circle" size={20} color="#94a3b8" />
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                style={styles.geoBtn}
                onPress={handleGeolocate}
                disabled={geoLoading || isSearchingLocation}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={t('search.nearMe')}
              >
                {geoLoading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="navigate" size={18} color="#fff" />
                    <Text style={styles.geoBtnText}>{t('search.nearMe')}</Text>
                  </>
                )}
              </TouchableOpacity>

              <FlatList
                data={locationSearchResults}
                keyExtractor={(item) => item.id}
                style={styles.locationResultsList}
                contentContainerStyle={[styles.locationResultsContent, TAB_BAR_SPACE_STYLE]}
                onScroll={onTabScroll}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                  !isSearchingLocation && locationSearchQuery.length >= 2 ? (
                    <View style={styles.locationEmptyContainer}>
                      <Ionicons name="search" size={48} color="#cbd5e1" />
                      <Text style={styles.locationEmptyText}>
                        {t('vehicles.noResultsFor', { query: locationSearchQuery })}
                      </Text>
                    </View>
                  ) : !isSearchingLocation && locationSearchQuery.length === 0 ? (
                    <View style={styles.locationEmptyContainer}>
                      <Ionicons name="location-outline" size={48} color="#cbd5e1" />
                      <Text style={styles.locationEmptyText}>
                        {t('vehicles.startTyping')}
                      </Text>
                    </View>
                  ) : null
                }
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.locationResultItem}
                    onPress={() => handleLocationSelect(item)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.locationResultIconContainer}>
                      <Ionicons
                        name={
                          item.fromMap
                            ? 'map'
                            : String(item.id).startsWith('recent_')
                              ? 'time-outline'
                              : item.type === 'city'
                                ? 'location'
                                : item.type === 'commune'
                                  ? 'map'
                                  : 'home'
                        }
                        size={22}
                        color={
                          item.fromMap
                            ? '#0ea5e9'
                            : item.type === 'city'
                              ? '#2563eb'
                              : item.type === 'commune'
                                ? '#10b981'
                                : '#64748b'
                        }
                      />
                    </View>
                    <View style={styles.locationResultContent}>
                      <Text style={styles.locationResultName}>{item.name}</Text>
                      <View style={styles.locationResultMeta}>
                        {item.fromMap && (
                          <Text style={styles.locationResultType}>{t('search.onMap')}</Text>
                        )}
                        {!item.fromMap && String(item.id).startsWith('recent_') && (
                          <Text style={styles.locationResultType}>{t('search.recentSearch')}</Text>
                        )}
                        {!item.fromMap &&
                          !String(item.id).startsWith('recent_') &&
                          item.type === 'city' && (
                            <Text style={styles.locationResultType}>{t('search.city')}</Text>
                          )}
                        {!item.fromMap && item.type === 'commune' && (
                          <Text style={styles.locationResultType}>{t('search.commune')}</Text>
                        )}
                        {!item.fromMap && item.type === 'neighborhood' && item.commune && (
                          <Text style={styles.locationResultType}>
                            {t('search.neighborhoodWithCommune', { commune: item.commune })}
                          </Text>
                        )}
                      </View>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#cbd5e1" />
                  </TouchableOpacity>
                )}
              />
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Liste horizontale de véhicules en bas - seulement quand on clique sur une clé */}
      {filteredVehiclesForList.length > 0 && (
        <View style={styles.vehiclesHorizontalList}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.vehiclesHorizontalListContent}
            snapToInterval={width * 0.85 + 16}
            decelerationRate="fast"
          >
            {filteredVehiclesForList.map((vehicle) => {
              const coverUri = getVehicleCoverUrl(vehicle);
              const vehicleTitle = vehicle.title || `${vehicle.brand || ''} ${vehicle.model || ''} ${vehicle.year || ''}`.trim();
              
              return (
                <TouchableOpacity
                  key={vehicle.id}
                  style={styles.vehicleHorizontalCard}
                  onPress={() => handleVehiclePress(vehicle)}
                  activeOpacity={0.9}
                >
                  {/* Image */}
                  <View style={styles.vehicleHorizontalCardImageContainer}>
                    {coverUri ? (
                      <MediaThumb
                        uri={coverUri}
                        style={styles.vehicleHorizontalCardImage}
                        resizeMode="cover"
                        isVideo={isVideoUrl(coverUri)}
                      />
                    ) : (
                      <View style={[styles.vehicleHorizontalCardImage, styles.vehicleHorizontalCardImagePlaceholder]}>
                        <Ionicons name="car-outline" size={40} color="#ccc" />
                      </View>
                    )}
                    {/* Badge optionnel - peut être ajouté plus tard si nécessaire */}
                  </View>
                  
                  {/* Contenu */}
                  <View style={styles.vehicleHorizontalCardContent}>
                    <Text style={styles.vehicleHorizontalCardTitle} numberOfLines={1}>
                      {vehicleTitle}
                    </Text>
                    
                    {/* Note */}
                    {vehicle.rating > 0 && (
                      <View style={styles.vehicleHorizontalCardRating}>
                        <Ionicons name="star" size={14} color={TRAVELER_COLORS.primary} />
                        <Text style={styles.vehicleHorizontalCardRatingText}>
                          {vehicle.rating.toFixed(1)}({vehicle.review_count || 0})
                        </Text>
                      </View>
                    )}
                    
                    {/* Prix */}
                    <View style={styles.vehicleHorizontalCardPrice}>
                      {vehicle.hourly_rental_enabled && vehicle.price_per_hour && (
                        <Text style={styles.vehicleHorizontalCardPriceText}>
                          À partir de {formatPrice(vehicle.price_per_hour)} /h
                        </Text>
                      )}
                      <Text style={styles.vehicleHorizontalCardPriceText}>
                        {vehicle.hourly_rental_enabled && vehicle.price_per_hour ? ' • ' : ''}
                        {formatPrice(vehicle.price_per_day)} {t('vehicles.perDay')}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Le menu de navigation en bas est maintenant géré par VehicleTabNavigator */}

      {/* Modal de sélection dates/heures - Style overlay en bas */}
      <VehicleDateTimePickerModal
        visible={showDateTimePicker}
        startDateTime={startDateTime}
        endDateTime={endDateTime}
        onClose={() => {
          setShowDateTimePicker(false);
          setPendingVehicleForAvailability(null);
        }}
        onConfirm={(start, end, rentalDaysIntent) => {
          setStartDateTime(start);
          setEndDateTime(end);
          handleDateTimeChange(start, end, rentalDaysIntent);
          
          // Si on vérifie la disponibilité d'un véhicule, fermer le modal d'abord puis vérifier
          if (pendingVehicleForAvailability) {
            setShowDateTimePicker(false);
            // Attendre que le modal se ferme avant de vérifier la disponibilité
            setTimeout(() => {
              handleAvailabilityCheckAfterDateSelection(start, end);
            }, 300);
          } else {
            setShowDateTimePicker(false);
          }
        }}
      />

      

      <VehicleFiltersModal
        visible={showFilters}
        onClose={() => setShowFilters(false)}
        onApply={handleFilterChange}
        initialFilters={filters}
      />

      {/* Modal Type de véhicule */}
      <VehicleTypeModal
        visible={showVehicleTypeModal}
        onClose={() => setShowVehicleTypeModal(false)}
        onSelect={(type) => {
          const newFilters = {
            ...filters,
            vehicleType: type,
            search: searchQuery.trim() || undefined,
            locationName: selectedLocationName || filters.locationName,
          };
          
          // Inclure les dates si elles sont définies
          if (startDate && endDate) {
            newFilters.startDate = startDate;
            newFilters.endDate = endDate;
            newFilters.rentalType = undefined;
          }
          
          setFilters(newFilters);
          
          // Nettoyer et appeler fetchVehicles
          const cleanedFilters: VehicleFilters = Object.fromEntries(
            Object.entries(newFilters).filter(([_, value]) => {
              if (value === undefined || value === '') return false;
              if (Array.isArray(value) && value.length === 0) return false;
              return true;
            })
          ) as VehicleFilters;
          
          console.log(`🔄 [VehiclesScreen] Type de véhicule sélectionné - Appel fetchVehicles:`, cleanedFilters);
          lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
        }}
        selectedType={filters.vehicleType}
      />

      {/* Modal Mode de location */}
      <RentalModeModal
        visible={showRentalModeModal}
        onClose={() => setShowRentalModeModal(false)}
        onSelect={(mode) => {
          const newFilters = { ...filters };
          
          if (mode === undefined) {
            // Désélectionner
            delete newFilters.autoBooking;
          } else {
            newFilters.autoBooking = mode === 'auto_booking';
          }
          
          // Inclure les autres filtres
          newFilters.search = searchQuery.trim() || undefined;
          newFilters.locationName = selectedLocationName || filters.locationName;
          
          // Inclure les dates si elles sont définies
          if (startDate && endDate) {
            newFilters.startDate = startDate;
            newFilters.endDate = endDate;
            newFilters.rentalType = undefined;
          }
          
          setFilters(newFilters);
          
          // Nettoyer et appeler fetchVehicles
          const cleanedFilters: VehicleFilters = Object.fromEntries(
            Object.entries(newFilters).filter(([_, value]) => {
              if (value === undefined || value === '') return false;
              if (Array.isArray(value) && value.length === 0) return false;
              return true;
            })
          ) as VehicleFilters;
          
          console.log(`🔄 [VehiclesScreen] Mode de location sélectionné - Appel fetchVehicles:`, cleanedFilters);
          lastVehicleSearchRef.current = cleanedFilters;
    fetchVehicles(cleanedFilters);
        }}
        selectedMode={filters.autoBooking === true ? 'auto_booking' : filters.autoBooking === false ? 'on_demand' : undefined}
      />

      {/* Modal véhicules alternatifs */}
      <Modal
        visible={showAlternativeVehiclesModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAlternativeVehiclesModal(false)}
      >
        <View style={styles.alternativeVehiclesModalOverlay}>
          <View style={styles.alternativeVehiclesModalContent}>
            <SafeAreaView edges={['top']} style={styles.alternativeVehiclesModalSafeArea}>
              <View style={styles.alternativeVehiclesModalHeader}>
                <View style={styles.alternativeVehiclesModalHeaderLeft}>
                  <Ionicons name="information-circle" size={24} color={TRAVELER_COLORS.primary} />
                  <View style={styles.alternativeVehiclesModalHeaderText}>
                    <Text style={styles.alternativeVehiclesModalTitle}>
                      {t('vehicles.unavailable')}
                    </Text>
                    <Text style={styles.alternativeVehiclesModalSubtitle}>
                      {t('vehicles.unavailableAlternatives')}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  onPress={() => setShowAlternativeVehiclesModal(false)}
                  style={styles.alternativeVehiclesModalClose}
                >
                  <Ionicons name="close" size={24} color="#333" />
                </TouchableOpacity>
              </View>
              
              <FlatList
                data={alternativeVehicles}
                keyExtractor={(item) => item.id}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.alternativeVehicleCard}
                    onPress={() => {
                      setShowAlternativeVehiclesModal(false);
                      handleVehiclePress(item);
                    }}
                    activeOpacity={0.7}
                  >
                    {(() => {
                      const u = getVehicleCoverUrl(item);
                      return u ? (
                        <MediaThumb
                          uri={u}
                          style={styles.alternativeVehicleImage}
                          resizeMode="cover"
                          isVideo={isVideoUrl(u)}
                        />
                      ) : null;
                    })()}
                    <View style={styles.alternativeVehicleContent}>
                      <Text style={styles.alternativeVehicleTitle} numberOfLines={1}>
                        {item.title || `${item.brand || ''} ${item.model || ''}`.trim()}
                      </Text>
                      {item.rating > 0 && (
                        <View style={styles.alternativeVehicleRating}>
                          <Ionicons name="star" size={14} color={TRAVELER_COLORS.primary} />
                          <Text style={styles.alternativeVehicleRatingText}>
                            {item.rating.toFixed(1)} ({item.review_count || 0})
                          </Text>
                        </View>
                      )}
                      <Text style={styles.alternativeVehiclePrice}>
                        {formatPrice(item.price_per_day)} {t('vehicles.perDay')}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color="#999" />
                  </TouchableOpacity>
                )}
                contentContainerStyle={[styles.alternativeVehiclesList, TAB_BAR_SPACE_STYLE]}
                onScroll={onTabScroll}
                scrollEventThrottle={16}
                ListEmptyComponent={
                  <View style={styles.alternativeVehiclesEmpty}>
                    <Text style={styles.alternativeVehiclesEmptyText}>
                      {t('vehicles.noAlternatives')}
                    </Text>
                  </View>
                }
              />
            </SafeAreaView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  headerContainer: {
    backgroundColor: '#1e293b', // slate-900 - même couleur que heroSection
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#1e293b',
  },
  backButton: {
    padding: 8,
    marginLeft: -8,
  },
  headerTitleContainer: {
    flex: 1,
    alignItems: 'center',
    marginHorizontal: 8,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topHeaderTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
  },
  headerPlaceholder: {
    width: 40,
  },
  safeArea: {
    backgroundColor: '#1e293b',
    flex: 0,
  },
  heroSection: {
    backgroundColor: '#1e293b', // slate-900
    paddingTop: isSmallScreen ? 12 : 16,
    paddingBottom: isSmallScreen ? 24 : 40,
    paddingHorizontal: isSmallScreen ? 16 : 20,
    position: 'relative',
    overflow: 'hidden',
  },
  heroContent: {
    alignItems: 'center',
    marginBottom: isSmallScreen ? 12 : 16,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 16,
    gap: 6,
  },
  heroBadgeText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  heroTitle: {
    fontSize: isSmallScreen ? 24 : 32,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: isSmallScreen ? 8 : 12,
    textAlign: 'center',
  },
  heroSubtitle: {
    fontSize: isSmallScreen ? 13 : 16,
    color: 'rgba(255, 255, 255, 0.7)',
    textAlign: 'center',
    paddingHorizontal: isSmallScreen ? 8 : 0,
  },
  heroAddVehicleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: VEHICLE_COLORS.primary,
    paddingVertical: isSmallScreen ? 10 : 12,
    paddingHorizontal: isSmallScreen ? 18 : 24,
    borderRadius: 12,
    marginTop: isSmallScreen ? 12 : 20,
  },
  heroAddVehicleBtnText: {
    color: '#fff',
    fontSize: isSmallScreen ? 14 : 16,
    fontWeight: '600',
  },
  searchBarContainer: {
    marginTop: isSmallScreen ? 16 : 24,
    paddingHorizontal: 0,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
    gap: 12,
  },
  searchTextWrapper: {
    flex: 1,
  },
  searchText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0f172a',
  },
  searchPlaceholder: {
    fontSize: 15,
    color: '#94a3b8',
  },
  filterIconBtn: {
    padding: 8,
    position: 'relative',
  },
  filterBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: '#ef4444',
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
  },
  searchIconBtn: {
    backgroundColor: '#2563eb',
    padding: 10,
    borderRadius: 12,
  },
  contentSection: {
    backgroundColor: '#f8f9fa',
    paddingTop: 24,
    paddingHorizontal: 20,
  },
  contentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    flexWrap: 'wrap',
    gap: 12,
  },
  contentHeaderLeft: {
    flex: 1,
    minWidth: 200,
  },
  contentTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#0f172a',
    marginBottom: 4,
  },
  contentSubtitle: {
    fontSize: 14,
    color: '#64748b',
  },
  addVehicleBtnMap: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    backgroundColor: '#2563eb',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
    marginTop: 8,
    marginHorizontal: 16,
  },
  addVehicleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563eb',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    gap: 8,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  addVehicleBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  resetAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  resetAllBtnText: {
    color: '#2563eb',
    fontSize: 13,
    fontWeight: '600',
  },
  resultsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12,
  },
  resultsCount: {
    flex: 1,
  },
  resultsCountText: {
    fontSize: 14,
    color: '#64748b',
  },
  resultsCountBold: {
    fontWeight: '600',
    color: '#0f172a',
  },
  showAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  showAllBtnText: {
    color: '#2563eb',
    fontSize: 13,
    fontWeight: '600',
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 15,
    color: '#64748b',
    fontWeight: '500',
  },
  searchBlurWrap: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 2990,
    elevation: 28,
    overflow: 'hidden',
  },
  searchBlurDim: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.28)',
  },
  searchToastWrap: {
    position: 'absolute',
    left: 20,
    right: 20,
    zIndex: 3000,
    elevation: 30,
    alignItems: 'center',
  },
  searchToast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    maxWidth: 360,
    width: '100%',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 20,
    elevation: 12,
  },
  searchToastIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: VEHICLE_COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  searchToastRadar: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: VEHICLE_COLORS.secondary,
  },
  searchToastTextCol: {
    flex: 1,
    minWidth: 0,
  },
  searchToastTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  searchToastSub: {
    marginTop: 2,
    color: 'rgba(255,255,255,0.55)',
    fontSize: 12,
    fontWeight: '500',
  },
  searchToastDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 2,
  },
  searchToastDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#fb923c',
  },
  header: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 16,
    zIndex: 1000,
    elevation: 5, // Pour Android
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    minHeight: 60, // Hauteur minimale du header
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -1,
  },
  headerCount: {
    fontSize: 13,
    color: '#64748b',
    marginTop: 2,
  },
  filterBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#ef4444',
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  searchWrapper: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    backgroundColor: '#ffffff',
    zIndex: 999,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    elevation: 4, // Pour Android
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 12,
  },
  searchTextWrapper: {
    flex: 1,
  },
  searchText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0f172a',
  },
  searchPlaceholder: {
    fontSize: 15,
    color: '#94a3b8',
  },
  filterDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2563eb',
  },
  filterDotInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#2563eb',
  },
  filtersRow: {
    backgroundColor: '#ffffff',
    paddingVertical: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: '#e2e8f0',
  },
  filtersContent: {
    paddingHorizontal: 20,
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#eff6ff',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563eb',
  },
  clearBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ef4444',
  },
  flatList: {
    zIndex: 1,
  },
  list: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 120,
    paddingHorizontal: 40,
  },
  emptyIcon: {
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 24,
  },
  resetBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 10,
  },
  resetBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef2f2',
    padding: 14,
    marginHorizontal: 20,
    marginTop: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: {
    flex: 1,
    color: '#dc2626',
    fontSize: 13,
    fontWeight: '500',
  },
  searchModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  searchModalDim: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  searchModalSheetWrap: {
    width: '100%',
    height: Math.min(Math.round(height * 0.78), height - 48),
  },
  searchModalSheet: {
    flex: 1,
    width: '100%',
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 24,
  },
  searchModalHandleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  searchModalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
  },
  searchModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 12,
  },
  searchModalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  searchModalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    flex: 1,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  searchModalHeaderSafeArea: {
    backgroundColor: '#ffffff',
  },
  searchModalScroll: {
    flex: 1,
  },
  searchModalScrollContent: {
    paddingBottom: 40,
  },
  searchInputs: {
    gap: 24,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 8,
  },
  searchFieldContainer: {
    gap: 10,
  },
  searchFieldLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    gap: 12,
  },
  inputIcon: {
    marginRight: 0,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: 16,
    color: '#0f172a',
    fontWeight: '500',
  },
  brandAutocomplete: {
    width: '100%',
  },
  modalLocationInput: {
    width: '100%',
  },
  searchModalActions: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 8,
  },
  modalFilterBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 16,
    gap: 6,
    position: 'relative',
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    overflow: 'visible',
    minWidth: 0, // Permet au flex de fonctionner correctement
  },
  modalFilterBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563eb',
    flexShrink: 1,
    numberOfLines: 1,
  },
  modalBadge: {
    backgroundColor: '#ef4444',
    borderRadius: 10,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    position: 'absolute',
    top: -2,
    right: -2,
    zIndex: 10,
  },
  modalBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  modalSearchBtn: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563eb',
    paddingVertical: 16,
    borderRadius: 16,
    gap: 8,
    shadowColor: '#2563eb',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  modalSearchBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  // Styles pour la recherche de localisation intégrée
  locationSearchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  locationSearchIcon: {
    marginRight: 10,
  },
  locationSearchInput: {
    flex: 1,
    fontSize: 16,
    color: '#0f172a',
    padding: 0,
    minWidth: 0,
  },
  locationSearchLoader: {
    marginLeft: 8,
  },
  locationSearchClear: {
    marginLeft: 8,
    padding: 4,
  },
  geoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: VEHICLE_COLORS.primary,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  geoBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  locationResultsList: {
    flex: 1,
  },
  locationResultsContent: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    flexGrow: 1,
  },
  locationResultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  locationResultIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  locationResultContent: {
    flex: 1,
  },
  locationResultName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 4,
  },
  locationResultMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationResultType: {
    fontSize: 13,
    color: '#64748b',
  },
  locationEmptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 40,
  },
  locationEmptyText: {
    fontSize: 16,
    color: '#94a3b8',
    marginTop: 16,
    textAlign: 'center',
  },
  // AMÉLIORATION: Nouveaux styles pour le design avec carte
  newContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  mapContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 0,
  },
  headerContainer: {
    backgroundColor: '#ffffff',
    zIndex: 10,
  },
  overlayContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
  topHeaderBar: {
    backgroundColor: '#ffffff',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 60,
  },
  topHeaderBarTransparent: {
    backgroundColor: 'transparent', // Complètement transparent pour laisser voir la carte
    borderBottomWidth: 0, // Pas de bordure en mode carte
    borderBottomColor: 'transparent',
    paddingBottom: 8, // Réduire l'espacement en bas
  },
  headerBackButton: {
    padding: 8,
    marginRight: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerBackButtonMap: {
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 20,
    padding: 8,
  },
  locationSection: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: 16,
    paddingRight: 12,
  },
  locationSectionMap: {
    backgroundColor: '#ffffff',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginRight: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  locationTextContainer: {
    flex: 1,
  },
  locationText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#333',
    lineHeight: 18,
  },
  locationSubtext: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
    lineHeight: 16,
  },
  dateTimeSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  currencyBadgeWrapper: {
    marginLeft: 8,
    flexShrink: 0,
  },
  dateTimeSectionMap: {
    backgroundColor: '#ffffff',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  dateTimeTextContainer: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  dateTimeText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#333',
    lineHeight: 18,
  },
  dateTimePlaceholder: {
    fontSize: 13,
    color: '#999',
    fontWeight: '500',
  },
  filtersBar: {
    backgroundColor: '#ffffff',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  filtersBarTransparent: {
    backgroundColor: 'transparent', // Complètement transparent pour laisser voir la carte
    borderBottomWidth: 0, // Pas de bordure en mode carte
    borderBottomColor: 'transparent',
    paddingTop: 4, // Réduire l'espacement en haut
  },
  filtersBarContent: {
    gap: 8,
    paddingRight: 16,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  filterButtonText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
  },
  filterDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: TRAVELER_COLORS.primary,
    marginLeft: 4,
  },
  filterDotInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: TRAVELER_COLORS.primary,
  },
  listButton: {
    position: 'absolute',
    bottom: TAB_BAR_SPACE + 4,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: TRAVELER_COLORS.primary,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 25,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 30,
  },
  listButtonWithBottomSheet: {
    bottom: 250,
  },
  listButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  mapButton: {
    position: 'absolute',
    bottom: TAB_BAR_SPACE + 4,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: TRAVELER_COLORS.primary,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 25,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 30,
  },
  mapButtonWithBottomSheet: {
    bottom: 250,
  },
  mapButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  bottomNavigation: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 8,
    paddingBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 10,
    zIndex: 20,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  navLabel: {
    fontSize: 11,
    color: '#999',
    marginTop: 4,
    fontWeight: '500',
  },
  navLabelActive: {
    color: TRAVELER_COLORS.primary,
    fontWeight: '600',
  },
  dateTimeSelectorRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  dateTimeOval: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: TRAVELER_COLORS.primary,
  },
  dateTimeOvalInactive: {
    borderColor: '#e0e0e0',
    backgroundColor: '#fafafa',
  },
  dateTimeLabel: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
    fontWeight: '500',
  },
  dateTimeValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '600',
  },
  searchButton: {
    backgroundColor: TRAVELER_COLORS.primary,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: TRAVELER_COLORS.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  searchButtonDisabled: {
    backgroundColor: '#ccc',
    shadowOpacity: 0,
  },
  searchButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  modalSafeArea: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    minHeight: '60%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#333',
  },
  modalBody: {
    padding: 20,
  },
  vehiclesHorizontalList: {
    position: 'absolute',
    bottom: TAB_BAR_SPACE + 14,
    left: 0,
    right: 0,
    height: 200,
    zIndex: 10,
  },
  vehiclesHorizontalListContent: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  vehicleHorizontalCard: {
    width: width * 0.85,
    marginRight: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  vehicleHorizontalCardImageContainer: {
    width: '100%',
    height: 120,
    position: 'relative',
  },
  vehicleHorizontalCardImage: {
    width: '100%',
    height: '100%',
  },
  vehicleHorizontalCardImagePlaceholder: {
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  vehicleHorizontalCardBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: '#000',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  vehicleHorizontalCardBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  vehicleHorizontalCardContent: {
    padding: 12,
  },
  vehicleHorizontalCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 6,
  },
  vehicleHorizontalCardRating: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    gap: 4,
  },
  vehicleHorizontalCardRatingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  vehicleHorizontalCardPrice: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  vehicleHorizontalCardPriceText: {
    fontSize: 14,
    fontWeight: '600',
    color: TRAVELER_COLORS.primary,
  },
  alternativeVehiclesModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  alternativeVehiclesModalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
    minHeight: '50%',
  },
  alternativeVehiclesModalSafeArea: {
    flex: 1,
  },
  alternativeVehiclesModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  alternativeVehiclesModalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
    marginRight: 12,
    gap: 12,
  },
  alternativeVehiclesModalHeaderText: {
    flex: 1,
  },
  alternativeVehiclesModalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#333',
    marginBottom: 8,
  },
  alternativeVehiclesModalSubtitle: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  alternativeVehiclesModalClose: {
    padding: 4,
  },
  alternativeVehiclesList: {
    padding: 20,
  },
  alternativeVehicleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    gap: 12,
  },
  alternativeVehicleImage: {
    width: 80,
    height: 80,
    borderRadius: 8,
  },
  alternativeVehicleContent: {
    flex: 1,
  },
  alternativeVehicleTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  alternativeVehicleRating: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    gap: 4,
  },
  alternativeVehicleRatingText: {
    fontSize: 12,
    color: '#666',
  },
  alternativeVehiclePrice: {
    fontSize: 14,
    fontWeight: '600',
    color: TRAVELER_COLORS.primary,
  },
  alternativeVehiclesEmpty: {
    padding: 40,
    alignItems: 'center',
  },
  alternativeVehiclesEmptyText: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
  },
  backToPropertiesButton: {
    position: 'absolute',
    right: 16,
    top: '50%',
    marginTop: -25, // Moitié de la hauteur du bouton (50px / 2)
    zIndex: 1000,
    elevation: 10,
  },
  backToPropertiesButtonInner: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#2E7D32',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#2E7D32',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
    borderWidth: 2,
    borderColor: '#fff',
  },
});

export default VehiclesScreen;

