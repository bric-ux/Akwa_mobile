import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  RefreshControl,
  ActivityIndicator,
  ScrollView,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect, useRoute } from '@react-navigation/native';
import { useHostBookings, HostBooking } from '../hooks/useHostBookings';
import { useAuth } from '../services/AuthContext';
import { useMyProperties } from '../hooks/useMyProperties';
import { supabase } from '../services/supabase';
import { useLanguage } from '../contexts/LanguageContext';
import CancellationDialog from '../components/CancellationDialog';
import HostCancellationDialog from '../components/HostCancellationDialog';
import SimpleMessageModal from '../components/SimpleMessageModal';
import GuestReviewModal from '../components/GuestReviewModal';
import GuestProfileModal from '../components/GuestProfileModal';
import HostBookingDetailsModal from '../components/HostBookingDetailsModal';
import { countUpcomingPropertyBookings } from '../utils/upcomingBookings';
import {
  fetchHostFinancialOverviewForBookings,
  HostFinancialOverview,
} from '../components/HostBookingFinancialAlerts';
import { useGuestReviews } from '../hooks/useGuestReviews';
import { useBookingModifications, BookingModificationRequest } from '../hooks/useBookingModifications';
import HostModificationRequestCard from '../components/HostModificationRequestCard';
import { getCommissionRates } from '../lib/commissions';
import { calculateHostNetAmount as calculateHostNetAmountCentralized } from '../lib/hostNetAmount';
import { useCurrency } from '../hooks/useCurrency';
import MediaThumb from '../components/MediaThumb';
import { getPropertyCoverUrl, isVideoUrl } from '../utils/media';
import { useTabNotificationBadges } from '../contexts/TabNotificationBadgesContext';
import { TAB_BAR_SPACE_STYLE } from '../navigation/floatingTabBar';

const HostBookingsScreen: React.FC = () => {
  const navigation = useNavigation();
  const { t } = useLanguage();
  const { currency, rates } = useCurrency();
  const { user } = useAuth();
  const { getHostBookings, updateBookingStatus, loading, error } = useHostBookings();
  const { getMyProperties } = useMyProperties();
  const { canReviewGuest } = useGuestReviews();
  const [bookings, setBookings] = useState<HostBooking[]>([]);
  const [allProperties, setAllProperties] = useState<any[]>([]);
  const [cohostRoles, setCohostRoles] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  // Ouverture directe depuis une notification ou un lien SMS (param openBookingId).
  const route = useRoute();
  const openBookingId = (route.params as { openBookingId?: string } | undefined)?.openBookingId;
  const [bookingsLoaded, setBookingsLoaded] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<'all' | 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'in_progress'>('all');
  const [cancellationDialogVisible, setCancellationDialogVisible] = useState(false);
  const [selectedBookingForCancellation, setSelectedBookingForCancellation] = useState<HostBooking | null>(null);
  const [hostCancellationDialogVisible, setHostCancellationDialogVisible] = useState(false);
  const [selectedBookingForHostCancellation, setSelectedBookingForHostCancellation] = useState<HostBooking | null>(null);
  const [guestReviewModalVisible, setGuestReviewModalVisible] = useState(false);
  const [selectedBookingForReview, setSelectedBookingForReview] = useState<HostBooking | null>(null);
  const [canReview, setCanReview] = useState<Record<string, boolean>>({});
  const [guestProfileModalVisible, setGuestProfileModalVisible] = useState(false);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [bookingDetailsModalVisible, setBookingDetailsModalVisible] = useState(false);
  const [selectedBookingForDetails, setSelectedBookingForDetails] = useState<HostBooking | null>(null);

  // Notification / lien SMS : sélectionner le logement, filtrer sur le statut et ouvrir le détail.
  useEffect(() => {
    if (!openBookingId || !bookingsLoaded) return;
    (navigation as any).setParams?.({ openBookingId: undefined });
    const target = bookings.find((b) => b.id === openBookingId);
    if (!target) {
      Alert.alert(t('common.error'), 'Réservation introuvable : elle a peut-être été annulée ou a expiré.');
      return;
    }
    if (target.properties?.id) setSelectedPropertyId(target.properties.id);
    setSelectedFilter(target.status === 'pending' ? 'pending' : 'all');
    if (target.status !== 'pending') {
      // Les demandes en attente restent visibles dans la liste, avec Accepter / Refuser.
      setSelectedBookingForDetails(target);
      setBookingDetailsModalVisible(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openBookingId, bookingsLoaded, bookings]);
  const [messageModalVisible, setMessageModalVisible] = useState(false);
  const [messageModalData, setMessageModalData] = useState<{
    bookingId: string;
    propertyId: string;
    otherParticipant: {
      id: string;
      name: string;
      isHost: boolean;
    };
  } | null>(null);
  const { markHostPropertyBookingsViewedForProperty, hasUnseenProperty, unseenPropertyCounts } =
    useTabNotificationBadges();
  const { getPendingRequestsForHost } = useBookingModifications();
  const [modificationRequests, setModificationRequests] = useState<BookingModificationRequest[]>([]);
  const [financialOverview, setFinancialOverview] = useState<HostFinancialOverview>({
    commissionDueByBookingId: {},
    penaltiesByBookingId: {},
  });

  const loadData = async () => {
    try {
      console.log('🔄 [HostBookingsScreen] Début du chargement des données...');
      
      // Charger toutes les propriétés de l'hôte (y compris masquées),
      // sinon l'hôte perd l'accès à ses réservations quand un admin masque la propriété.
      const properties = await getMyProperties();
      console.log('🏠 [HostBookingsScreen] Propriétés chargées:', (properties || []).length);

      // Logements co-gérés : réservations en lecture seule.
      const { data: cohostedData } = await (supabase as any).rpc('my_cohosted_properties');
      const cohosted: any[] = cohostedData || [];
      setCohostRoles(Object.fromEntries(cohosted.map((c) => [c.property_id, c.role])));

      // Charger les réservations
      const hostBookings = await getHostBookings(cohosted.map((c) => c.property_id));
      const cohostedProperties = cohosted
        .filter((c) => !(properties || []).some((p: any) => p.id === c.property_id))
        .map((c) => {
          const fromBooking: any = hostBookings.find((b: any) => b.properties?.id === c.property_id)?.properties;
          return {
            ...(fromBooking || { id: c.property_id, title: c.property_title, images: c.property_photo ? [c.property_photo] : [] }),
            is_cohosted: true,
          };
        });
      setAllProperties([...(properties || []), ...cohostedProperties]);
      console.log('📦 [HostBookingsScreen] Réservations chargées:', hostBookings.length);
      setBookings(hostBookings);
      setBookingsLoaded(true);

      if (user && hostBookings.length > 0) {
        const ov = await fetchHostFinancialOverviewForBookings(
          user.id,
          hostBookings.map((b) => b.id),
          'property'
        );
        setFinancialOverview(ov);
      } else {
        setFinancialOverview({
          commissionDueByBookingId: {},
          penaltiesByBookingId: {},
        });
      }
      
      // Vérifier quelles réservations peuvent être évaluées
      const reviewChecks: Record<string, boolean> = {};
      for (const booking of hostBookings) {
        if (booking.status === 'completed' && booking.guest_id && booking.properties?.id) {
          const canReview = await canReviewGuest(booking.id);
          reviewChecks[booking.id] = canReview;
        }
      }
      setCanReview(reviewChecks);
      
      // Charger les demandes de modification en attente
      if (user) {
        const requests = await getPendingRequestsForHost(user.id);
        setModificationRequests(requests);
        console.log('📝 [HostBookingsScreen] Demandes de modification chargées:', requests.length);
      }
      
      console.log('✅ [HostBookingsScreen] Chargement terminé avec succès');
    } catch (err: any) {
      console.error('❌ [HostBookingsScreen] Erreur lors du chargement:', err);
      console.error('❌ [HostBookingsScreen] Détails de l\'erreur:', {
        message: err?.message,
        stack: err?.stack,
        error: err
      });
    }
  };

  const loadBookings = async () => {
    await loadData();
  };

  // Charger les données quand l'écran devient actif (ne pas tout marquer vu ici)
  useFocusEffect(
    React.useCallback(() => {
      if (user) {
        loadData();
      }
    }, [user])
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadBookings();
    setRefreshing(false);
  };

  const handleStatusUpdate = async (booking: HostBooking, status: 'confirmed' | 'cancelled') => {
    if (status === 'cancelled' && (booking.status === 'confirmed' || booking.status === 'in_progress')) {
      // Pour les réservations confirmées ou en cours, utiliser le dialogue d'annulation avec pénalité pour hôte
      setSelectedBookingForHostCancellation(booking);
      setHostCancellationDialogVisible(true);
      return;
    }
    
    // Pour les confirmations ou les refus de réservations pending, utiliser l'ancien système
    Alert.alert(
      status === 'confirmed' ? t('hostBookings.confirmBooking') : t('hostBookings.cancelBooking'),
      status === 'confirmed' ? t('hostBookings.confirmBookingConfirm') : t('hostBookings.cancelBookingConfirm'),
      [
        {
          text: t('common.cancel'),
          style: 'cancel',
        },
        {
          text: status === 'confirmed' ? t('hostBookings.confirm') : t('hostBookings.reject'),
          style: status === 'cancelled' ? 'destructive' : 'default',
          onPress: async () => {
            try {
              console.log('🔄 [HostBookingsScreen] Mise à jour réservation:', booking.id, 'vers:', status);
              const result = await updateBookingStatus(booking.id, status);
              console.log('📊 [HostBookingsScreen] Résultat mise à jour:', result);
              
              if (result.success) {
                Alert.alert(
                  t('common.success'),
                  status === 'confirmed' ? t('hostBookings.bookingConfirmed') : t('hostBookings.bookingCancelled'),
                  [{ text: t('common.ok'), onPress: () => loadBookings() }]
                );
              } else {
                const errorMessage = result.error || t('hostBookings.updateError');
                console.error('❌ [HostBookingsScreen] Erreur mise à jour:', errorMessage);
                Alert.alert(t('common.error'), errorMessage);
              }
            } catch (error: any) {
              console.error('❌ [HostBookingsScreen] Erreur inattendue:', error);
              Alert.alert(t('common.error'), error?.message || t('common.errorOccurred'));
            }
          },
        },
      ]
    );
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const getEffectiveStatus = (item: HostBooking): string => {
    if (item.status === 'cancelled' || item.status === 'completed') {
      return item.status;
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const checkIn = new Date(item.check_in_date);
    checkIn.setHours(0, 0, 0, 0);
    const checkOut = new Date(item.check_out_date);
    checkOut.setHours(0, 0, 0, 0);
    if (checkOut < today) return 'completed';
    if (checkIn <= today && checkOut > today && item.status === 'confirmed') return 'in_progress';
    return item.status;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending':
        return '#FFA500';
      case 'confirmed':
        return '#4CAF50';
      case 'in_progress':
        return '#2196F3';
      case 'cancelled':
        return '#F44336';
      case 'completed':
        return '#2196F3';
      default:
        return '#666';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'pending':
        return t('hostBookings.pending');
      case 'confirmed':
        return t('hostBookings.confirmed');
      case 'cancelled':
        return t('hostBookings.cancelled');
      case 'completed':
        return t('hostBookings.completed');
      case 'in_progress':
        return t('hostBookings.inProgress');
      default:
        return status;
    }
  };

  const isBookingInProgress = (booking: HostBooking) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const checkIn = new Date(booking.check_in_date);
    checkIn.setHours(0, 0, 0, 0);
    const checkOut = new Date(booking.check_out_date);
    checkOut.setHours(0, 0, 0, 0);
    
    return booking.status === 'confirmed' && checkIn <= today && checkOut > today;
  };


  // Fonction pour obtenir toutes les propriétés avec leurs réservations
  const getPropertiesWithBookings = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Créer une map des réservations par propriété
    const bookingsByProperty = new Map<string, HostBooking[]>();
    bookings.forEach(booking => {
      if (!booking.properties || !booking.properties.id) return;
      const propertyId = booking.properties.id;
      if (!bookingsByProperty.has(propertyId)) {
        bookingsByProperty.set(propertyId, []);
      }
      bookingsByProperty.get(propertyId)!.push(booking);
    });

    // Filtrer les doublons de propriétés (au cas où)
    const uniqueProperties = Array.from(
      new Map(allProperties.map(prop => [prop.id, prop])).values()
    );

    // Créer la liste de toutes les propriétés avec leurs stats
    const propertiesWithStats = uniqueProperties.map(property => {
      const propertyBookings = bookingsByProperty.get(property.id) || [];
      
      const stats = {
        total: propertyBookings.length,
        pending: 0,
        confirmed: 0,
        cancelled: 0,
        completed: 0,
        inProgress: 0,
        upcoming: 0,
      };

      let isCurrentlyOccupied = false;

      propertyBookings.forEach(booking => {
        if (booking.status === 'pending') stats.pending++;
        if (booking.status === 'confirmed') stats.confirmed++;
        if (booking.status === 'cancelled') stats.cancelled++;
        if (booking.status === 'completed') stats.completed++;
        
        // Vérifier si en cours
        try {
          const checkIn = new Date(booking.check_in_date);
          checkIn.setHours(0, 0, 0, 0);
          const checkOut = new Date(booking.check_out_date);
          checkOut.setHours(0, 0, 0, 0);
          
          if (booking.status === 'confirmed' && checkIn <= today && checkOut > today) {
            stats.inProgress++;
            isCurrentlyOccupied = true;
          }
        } catch (dateError) {
          console.error('Erreur lors du traitement des dates:', dateError);
        }
      });

      stats.upcoming = countUpcomingPropertyBookings(propertyBookings, isBookingInProgress);

      return {
        property: {
          id: property.id,
          title: property.title,
          price_per_night: property.price_per_night,
          images: property.images || [],
          property_photos: property.property_photos || [],
          location: property.locations ? {
            id: property.locations.id,
            name: property.locations.name,
            type: property.locations.type,
            latitude: property.locations.latitude,
            longitude: property.locations.longitude,
            parent_id: property.locations.parent_id
          } : undefined,
          locations: property.locations
        },
        bookings: propertyBookings,
        stats,
        isCurrentlyOccupied,
        // Disponible si pas occupée maintenant (les résas passées ne bloquent plus)
        isAvailable: !isCurrentlyOccupied,
      };
    });

    // Trier : demandes non vues / pending d'abord, puis occupées, puis avec réservations
    const sorted = propertiesWithStats.sort((a, b) => {
      const aUnseen = unseenPropertyCounts[a.property.id] || 0;
      const bUnseen = unseenPropertyCounts[b.property.id] || 0;
      if (aUnseen !== bUnseen) return bUnseen - aUnseen;
      if (a.stats.pending !== b.stats.pending) return b.stats.pending - a.stats.pending;
      if (a.isCurrentlyOccupied && !b.isCurrentlyOccupied) return -1;
      if (!a.isCurrentlyOccupied && b.isCurrentlyOccupied) return 1;
      if (a.stats.total > 0 && b.stats.total === 0) return -1;
      if (a.stats.total === 0 && b.stats.total > 0) return 1;
      return b.stats.total - a.stats.total;
    });

    console.log('🏠 Propriétés chargées:', sorted.length);
    sorted.forEach((p, idx) => {
      console.log(`  ${idx + 1}. ${p.property?.title || 'Sans titre'} - ${p.stats.total} réservation(s) - ${p.isAvailable ? 'Disponible' : p.isCurrentlyOccupied ? 'Occupée' : 'Avec réservations'}`);
    });

    return sorted;
  };

  const propertiesWithBookings = getPropertiesWithBookings();
  
  // Obtenir les réservations de la propriété sélectionnée
  const getSelectedPropertyBookings = () => {
    if (!selectedPropertyId) return [];
    
    const propertyBookings = bookings.filter(b => b.properties?.id === selectedPropertyId);
    
    const filtered = propertyBookings.filter(booking => {
      if (selectedFilter === 'all') return true;
      if (selectedFilter === 'in_progress') return isBookingInProgress(booking);
      return booking.status === selectedFilter;
    });

    // Demandes pending (surtout non vues) en premier, puis plus récentes
    return [...filtered].sort((a, b) => {
      const aPending = a.status === 'pending' ? 1 : 0;
      const bPending = b.status === 'pending' ? 1 : 0;
      if (aPending !== bPending) return bPending - aPending;
      const aUnseen = a.status === 'pending' && !(a as any).host_viewed_at ? 1 : 0;
      const bUnseen = b.status === 'pending' && !(b as any).host_viewed_at ? 1 : 0;
      if (aUnseen !== bUnseen) return bUnseen - aUnseen;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  };

  const selectedPropertyBookings = getSelectedPropertyBookings();
  const selectedProperty = propertiesWithBookings.find(p => p.property?.id === selectedPropertyId);

  const getHostPropertyCoverUri = (property: any): string => {
    if (!property) {
      return getPropertyCoverUrl({ photos: undefined, images: undefined });
    }
    const rawPhotos = property.photos ?? property.property_photos;
    return getPropertyCoverUrl({
      photos: rawPhotos,
      images: property.images,
    });
  };

  // ✅ Utiliser DIRECTEMENT host_net_amount stocké, sinon recalculer (fallback uniquement pour anciennes réservations)
  const getHostNetAmount = (booking: HostBooking): number => {
    // 1. PRIORITÉ ABSOLUE: Utiliser host_net_amount stocké directement dans la réservation
    if (booking.host_net_amount !== undefined && booking.host_net_amount !== null) {
      if (__DEV__) console.log('✅ [HostBookingsScreen] Utilisation DIRECTE host_net_amount stocké - AUCUN recalcul:', booking.host_net_amount);
      return booking.host_net_amount;
    }
    
    // 2. FALLBACK: Recalculer uniquement pour les anciennes réservations sans données stockées
    if (__DEV__) console.log('⚠️ [HostBookingsScreen] Recalcul (fallback pour anciennes réservations sans host_net_amount)');
    
    const checkIn = new Date(booking.check_in_date);
    const checkOut = new Date(booking.check_out_date);
    const nights = Math.ceil((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24));
    
    // Vérifier que discount_amount est bien récupéré
    const discountAmount = booking.discount_amount !== undefined && booking.discount_amount !== null 
      ? booking.discount_amount 
      : 0;
    
    // Vérifier que toutes les données nécessaires sont présentes
    if (discountAmount === 0 && booking.discount_applied) {
      console.warn('⚠️ [HostBookingsScreen] ATTENTION: discount_applied=true mais discount_amount=0 pour réservation', booking.id);
    }
    
    // Recalculer uniquement en fallback
    const calculated = calculateHostNetAmountCentralized({
      pricePerNight: booking.properties?.price_per_night || 0,
      nights: nights,
      discountAmount: discountAmount,
      cleaningFee: booking.properties?.cleaning_fee || 0,
      taxesPerNight: booking.properties?.taxes || 0,
      freeCleaningMinDays: booking.properties?.free_cleaning_min_days || null,
      status: booking.status || 'confirmed',
      serviceType: 'property',
    });
    
    // Log pour debug avec vérification des données
    console.log('📊 [HostBookingsScreen] Calcul host_net_amount pour réservation', booking.id, {
      host_net_amount_stocké: booking.host_net_amount,
      host_net_amount_calculé: calculated.hostNetAmount,
      différence: booking.host_net_amount ? (calculated.hostNetAmount - booking.host_net_amount) : 0,
      données_récupérées: {
        discount_amount: booking.discount_amount,
        discount_applied: booking.discount_applied,
        discount_amount_type: typeof booking.discount_amount,
        discount_amount_is_null: booking.discount_amount === null,
        discount_amount_is_undefined: booking.discount_amount === undefined,
      },
      paramètres_calcul: {
        pricePerNight: booking.properties?.price_per_night || 0,
        nights: nights,
        discountAmount: discountAmount,
        cleaningFee: booking.properties?.cleaning_fee || 0,
        taxesPerNight: booking.properties?.taxes || 0,
        freeCleaningMinDays: booking.properties?.free_cleaning_min_days || null,
      },
      détails_calcul: {
        basePrice: calculated.basePrice,
        priceAfterDiscount: calculated.priceAfterDiscount,
        effectiveCleaningFee: calculated.effectiveCleaningFee,
        effectiveTaxes: calculated.effectiveTaxes,
        hostCommissionHT: calculated.hostCommissionHT,
        hostCommissionVAT: calculated.hostCommissionVAT,
        hostCommission: calculated.hostCommission,
      }
    });
    
    // Utiliser la valeur calculée uniquement en fallback (anciennes réservations sans données stockées)
    return calculated.hostNetAmount;
  };

  const formatAmountForBooking = (amountXof: number, booking: HostBooking): string => {
    if (amountXof === 0) {
      return '0 FCFA';
    }
    // Priorité à la devise choisie par l'utilisateur (EUR), sinon devise de la réservation
    const bookingCurrency = (currency !== 'XOF' ? currency : null) || ((booking as any).payment_currency || currency) as 'XOF' | 'EUR' | 'USD';
    const bookingRate =
      Number((booking as any).exchange_rate) ||
      (bookingCurrency === 'EUR' ? Number(rates.EUR) : bookingCurrency === 'USD' ? Number(rates.USD) : 0);

    if (bookingCurrency === 'EUR' && bookingRate > 0) {
      const eur = amountXof / bookingRate;
      if (eur < 0.02) {
        return `${Math.round(amountXof).toLocaleString('fr-FR')} FCFA`;
      }
      return `${eur.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    }
    if (bookingCurrency === 'USD' && bookingRate > 0) {
      const usd = amountXof / bookingRate;
      if (usd < 0.02) {
        return `${Math.round(amountXof).toLocaleString('fr-FR')} FCFA`;
      }
      return `${usd.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
    }
    return `${Math.round(amountXof).toLocaleString('fr-FR')} FCFA`;
  };

  const renderBookingCard = ({ item }: { item: HostBooking }) => {
    const bookingCoverUri = getHostPropertyCoverUri(item.properties);
    // Co-gestion : consultation seulement (accepter / annuler = hôte principal).
    const readOnly =
      !!user && !!(item.properties as any)?.host_id && (item.properties as any).host_id !== user.id;
    // Co-hôte « Gestion complète » : peut accepter / refuser une demande en attente.
    const cohostFull = readOnly && cohostRoles[(item.properties as any)?.id] === 'full';
    return (
    <View style={styles.bookingCard}>
      <View style={styles.bookingHeader}>
        <View style={styles.propertyInfo}>
          <MediaThumb
            uri={bookingCoverUri}
            style={styles.propertyImage}
            resizeMode="cover"
            isVideo={isVideoUrl(bookingCoverUri)}
          />
          <View style={styles.propertyDetails}>
            <View style={styles.propertyTitleRow}>
              <Text style={styles.propertyTitle} numberOfLines={2}>
                {item.properties?.title || t('messages.property')}
              </Text>
            </View>
            <Text style={styles.propertyLocation}>
              {item.properties?.location?.name || item.properties?.locations?.name || t('hostBookings.unknownLocation')}
            </Text>
          </View>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: getStatusColor(getEffectiveStatus(item)) }]}>
          <Text style={styles.statusText}>{getStatusText(getEffectiveStatus(item))}</Text>
        </View>
      </View>

      <View style={styles.bookingDetails}>
        <View style={styles.detailRow}>
          <Ionicons name="person" size={16} color="#666" />
          <Text style={styles.detailText}>
            {item.guest_profile ? `${item.guest_profile.first_name} ${item.guest_profile.last_name}` : t('hostBookings.unknownGuest')}
          </Text>
        </View>
        
        <View style={styles.detailRow}>
          <Ionicons name="calendar" size={16} color="#666" />
          <Text style={styles.detailText}>
            {formatDate(item.check_in_date)} - {formatDate(item.check_out_date)}
          </Text>
        </View>
        
        <View style={styles.detailRow}>
          <Ionicons name="people" size={16} color="#666" />
          <Text style={styles.detailText}>
            {item.guests_count} {item.guests_count > 1 ? t('hostBookings.guests') : t('hostBookings.guest')}
          </Text>
        </View>
        
        <View style={styles.detailRow}>
          <Ionicons name="cash" size={16} color="#10b981" />
          <Text style={[styles.detailText, { color: '#10b981', fontWeight: '600' }]}>
            Vous recevez : {formatAmountForBooking(getHostNetAmount(item), item)}
          </Text>
        </View>

        {((financialOverview.commissionDueByBookingId[item.id] ?? 0) > 0 ||
          (financialOverview.penaltiesByBookingId[item.id]?.length ?? 0) > 0) && (
          <View style={styles.overviewFinancialRow}>
            {(financialOverview.commissionDueByBookingId[item.id] ?? 0) > 0 && (
              <View style={styles.overviewChipDanger}>
                <Ionicons name="alert-circle" size={14} color="#991b1b" />
                <Text style={styles.overviewChipDangerText}>{t('hostBookings.commissionDue')}</Text>
              </View>
            )}
            {(financialOverview.penaltiesByBookingId[item.id]?.length ?? 0) > 0 && (
              <View style={styles.overviewChipWarn}>
                <Ionicons name="warning" size={14} color="#92400e" />
                <Text style={styles.overviewChipWarnText}>{t('hostBookings.penalty')}</Text>
              </View>
            )}
          </View>
        )}
      </View>

      {item.message_to_host && (
        <View style={styles.messageContainer}>
          <Text style={styles.messageLabel}>{t('hostBookings.guestMessage')}</Text>
          <Text style={styles.messageText}>{item.message_to_host}</Text>
        </View>
      )}

      {/* Afficher la demande de modification en attente directement sur la réservation */}
      {(() => {
        const pendingRequest = modificationRequests.find(req => req.booking_id === item.id);
        if (pendingRequest) {
          const guestName = item.guest_profile
            ? `${item.guest_profile.first_name} ${item.guest_profile.last_name}`.trim()
            : 'Voyageur';
          const propertyTitle = item.properties?.title || 'Propriété';
          
          return (
            <View style={styles.modificationRequestOnBooking}>
              <HostModificationRequestCard
                request={pendingRequest}
                guestName={guestName}
                propertyTitle={propertyTitle}
                onUpdated={loadData}
              />
            </View>
          );
        }
        return null;
      })()}

      {/* Boutons d'action */}
      <View style={styles.actionButtonsContainer}>
        {/* Bouton Détails */}
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => {
            const due = financialOverview.commissionDueByBookingId[item.id];
            if (due != null && due > 0) {
              Alert.alert(
                t('hostBookings.commissionPlatform'),
                t('hostBookings.commissionPlatformDesc'),
                [
                  {
                    text: t('common.cancel'),
                    style: 'cancel',
                  },
                  {
                    text: t('hostBookings.viewBookingDetails'),
                    onPress: () => {
                      setSelectedBookingForDetails(item);
                      setBookingDetailsModalVisible(true);
                    },
                  },
                  {
                    text: t('hostBookings.payCommission'),
                    onPress: () =>
                      navigation.navigate('Penalties' as never, {
                        initialTab: 'commissions',
                      } as never),
                  },
                ]
              );
              return;
            }
            setSelectedBookingForDetails(item);
            setBookingDetailsModalVisible(true);
          }}
        >
          <Ionicons name="receipt-outline" size={16} color="#2E7D32" />
          <Text style={styles.actionButtonText}>{t('hostBookings.viewDetailsShort')}</Text>
        </TouchableOpacity>

        {/* Bouton Contacter le voyageur - disponible pour toutes les réservations sauf annulées */}
        {!readOnly && item.status !== 'cancelled' && item.guest_id && item.properties?.id && (
          <>
            <TouchableOpacity
              style={[styles.actionButton, styles.contactButton]}
              onPress={() => {
                const guestName =
                  `${item.guest_profile?.first_name || ''} ${item.guest_profile?.last_name || ''}`.trim() ||
                  'Voyageur';
                setMessageModalData({
                  bookingId: item.id,
                  propertyId: item.properties!.id,
                  otherParticipant: {
                    id: item.guest_id,
                    name: guestName,
                    isHost: false,
                  },
                });
                setMessageModalVisible(true);
              }}
            >
              <Ionicons name="chatbubble-outline" size={16} color="#e67e22" />
              <Text style={[styles.actionButtonText, styles.contactButtonText]}>{t('bookings.contact')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionButton, styles.profileButton]}
              onPress={() => {
                setSelectedGuestId(item.guest_id);
                setGuestProfileModalVisible(true);
              }}
            >
              <Ionicons name="person-outline" size={16} color="#2563eb" />
              <Text style={[styles.actionButtonText, styles.profileButtonText]}>{t('hostBookings.viewProfile')}</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {(() => {
        // Vérifier si le séjour a déjà commencé
        const checkInDate = new Date(item.check_in_date);
        checkInDate.setHours(0, 0, 0, 0);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const hasAlreadyStarted = checkInDate <= today;

        const shouldShowButtons = (!readOnly || cohostFull) && item.status === 'pending';
        
        if (shouldShowButtons) {
          console.log('🔘 [HostBookingsScreen] Boutons d\'action pour réservation:', {
            bookingId: item.id,
            status: item.status,
            hasAlreadyStarted,
            checkInDate: item.check_in_date,
            today: today.toISOString()
          });
        }

        return shouldShowButtons && (
          <View style={styles.actionButtons}>
            <TouchableOpacity
              style={[styles.actionButton, styles.confirmButton]}
              onPress={() => {
                console.log('✅ [HostBookingsScreen] Bouton Confirmer cliqué pour réservation:', item.id);
                handleStatusUpdate(item, 'confirmed');
              }}
            >
              <Ionicons name="checkmark" size={16} color="#fff" />
              <Text style={styles.actionButtonText}>{t('hostBookings.confirm')}</Text>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={[styles.actionButton, styles.cancelButton]}
              onPress={() => {
                console.log('❌ [HostBookingsScreen] Bouton Refuser cliqué pour réservation:', item.id);
                handleStatusUpdate(item, 'cancelled');
              }}
            >
              <Ionicons name="close" size={16} color="#fff" />
              <Text style={styles.actionButtonText}>{t('hostBookings.reject')}</Text>
            </TouchableOpacity>
          </View>
        );
      })()}

      {readOnly && !(cohostFull && item.status === 'pending') && (
        <Text style={styles.cohostNote}>
          {cohostFull
            ? 'Co-gestion : l’annulation reste à l’hôte principal.'
            : 'Co-gestion : l’hôte principal accepte ou annule.'}
        </Text>
      )}

      {/* Bouton Annuler pour les réservations confirmées ou en cours */}
      {!readOnly && (item.status === 'confirmed' || item.status === 'in_progress') && (
        <View style={styles.actionButtonsContainer}>
          <TouchableOpacity
            style={[styles.actionButton, styles.cancelActionButton]}
            onPress={() => {
              setSelectedBookingForHostCancellation(item);
              setHostCancellationDialogVisible(true);
            }}
          >
            <Ionicons name="close-outline" size={16} color="#e74c3c" />
            <Text style={[styles.actionButtonText, styles.cancelActionButtonText]}>{t('common.cancel')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Bouton Évaluer l'invité (seulement pour les réservations terminées) */}
 {!readOnly && item.status === 'completed' && 
       item.guest_id && 
       item.properties?.id && 
       canReview[item.id] && (
        <View style={styles.reviewButtonContainer}>
          <TouchableOpacity
            style={styles.reviewButton}
            onPress={() => {
              setSelectedBookingForReview(item);
              setGuestReviewModalVisible(true);
            }}
          >
            <Ionicons name="star" size={16} color="#FFA500" />
            <Text style={styles.reviewButtonText}>{t('hostBookings.evaluateGuest')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
    );
  };

  // Si l'utilisateur n'est pas connecté, afficher le bouton de connexion
  if (!user) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.centerContainer}>
          <Ionicons name="person-outline" size={64} color="#ccc" />
          <Text style={styles.emptyTitle}>{t('auth.loginRequired')}</Text>
          <Text style={styles.emptySubtitle}>
            {t('hostBookings.loginRequiredDesc')}
          </Text>
          <TouchableOpacity
            style={styles.exploreButton}
            onPress={() => navigation.navigate('Auth' as never)}
          >
            <Text style={styles.exploreButtonText}>{t('auth.login')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <View style={styles.placeholder} />
        <Text style={styles.headerTitle}>{t('hostBookings.title')}</Text>
        <View style={styles.placeholder} />
      </View>

      {!selectedPropertyId ? (
        // Vue liste des propriétés
        <>

          {loading && !refreshing ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#e67e22" />
              <Text style={styles.loadingText}>{t('hostBookings.loading')}</Text>
            </View>
          ) : error ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="alert-circle-outline" size={64} color="#e74c3c" />
              <Text style={styles.emptyTitle}>{t('hostBookings.loadingError')}</Text>
              <Text style={styles.emptySubtitle}>
                {error || t('hostBookings.loadingErrorDesc')}
              </Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={handleRefresh}
              >
                <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : allProperties.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="home-outline" size={64} color="#ccc" />
              <Text style={styles.emptyTitle}>{t('hostBookings.noProperties') || 'Aucune propriété'}</Text>
              <Text style={styles.emptySubtitle}>
                {t('hostBookings.noPropertiesDesc') || 'Vous n\'avez pas encore de propriété. Ajoutez-en une pour commencer à recevoir des réservations.'}
              </Text>
            </View>
          ) : propertiesWithBookings.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="calendar-outline" size={64} color="#ccc" />
              <Text style={styles.emptyTitle}>{t('hostBookings.noBookings') || 'Aucune réservation'}</Text>
              <Text style={styles.emptySubtitle}>
                {t('hostBookings.noBookingsDesc') || 'Vous n\'avez pas encore de réservation pour vos propriétés.'}
              </Text>
            </View>
          ) : (
            <FlatList
              data={propertiesWithBookings}
              keyExtractor={(item, index) => item.property?.id ? `${item.property.id}-${index}` : `property-${index}`}
              renderItem={({ item }) => {
                const listCoverUri = getHostPropertyCoverUri(item.property);
                const showDot = item.property?.id ? hasUnseenProperty(item.property.id) : false;
                return (
                <TouchableOpacity
                  style={[
                    styles.propertyCard,
                    item.isCurrentlyOccupied && styles.propertyCardOccupied
                  ]}
                  onPress={() => {
                    const id = item.property?.id || null;
                    setSelectedPropertyId(id);
                    if (id) void markHostPropertyBookingsViewedForProperty(id);
                  }}
                >
                  <View style={styles.propertyCardImageContainer}>
                    <MediaThumb
                      uri={listCoverUri}
                      style={styles.propertyCardImage}
                      resizeMode="cover"
                      isVideo={isVideoUrl(listCoverUri)}
                    />
                    {showDot ? <View style={styles.unseenDot} /> : null}
                  </View>
                  <View style={styles.propertyCardContent}>
                    <View style={styles.propertyCardHeader}>
                      <View style={styles.propertyCardTitleRow}>
                        <Text style={styles.propertyCardTitle} numberOfLines={2}>
                          {item.property?.title || t('messages.property')}
                        </Text>
                        {showDot ? <View style={styles.unseenDotInline} /> : null}
                      </View>
                      <View style={styles.propertyCardBadges}>
                        {(item.property as any)?.is_cohosted && (
                          <View style={styles.cohostBadge}>
                            <Text style={styles.cohostBadgeText}>Co-gestion</Text>
                          </View>
                        )}
                        {item.stats.pending > 0 && (
                          <View style={styles.pendingBadgeSmall}>
                            <Text style={styles.pendingBadgeSmallText}>
                              {item.stats.pending} demande{item.stats.pending > 1 ? 's' : ''}
                            </Text>
                          </View>
                        )}
                        {item.stats.upcoming > 0 && (
                          <View style={styles.upcomingBadgeSmall}>
                            <Ionicons name="calendar-outline" size={12} color="#fff" />
                            <Text style={styles.upcomingBadgeSmallText}>
                              {t('hostBookings.upcomingBadge', { count: item.stats.upcoming })}
                            </Text>
                          </View>
                        )}
                        {item.isCurrentlyOccupied ? (
                          <View style={styles.occupiedBadgeSmall}>
                            <Ionicons name="time" size={12} color="#fff" />
                            <Text style={styles.occupiedBadgeSmallText}>{t('hostBookings.occupied')}</Text>
                          </View>
                        ) : item.isAvailable ? (
                          <View style={styles.availableBadgeSmall}>
                            <Ionicons name="checkmark-circle" size={12} color="#fff" />
                            <Text style={styles.availableBadgeSmallText}>{t('hostBookings.available')}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <Text style={styles.propertyCardLocation}>
                      {item.property?.location?.name || item.property?.locations?.name || t('hostBookings.unknownLocation')}
                    </Text>
                    {item.stats.upcoming > 0 && (
                      <Text style={styles.upcomingLineText}>
                        {item.stats.upcoming}{' '}
                        {item.stats.upcoming > 1 ? t('hostBookings.reservations') : t('hostBookings.reservation')}{' '}
                        {t('hostBookings.upcomingSuffix')}
                      </Text>
                    )}
                    
                    <View style={styles.statusInfo}>
                      {item.isAvailable ? (
                        <View style={styles.statusRow}>
                          <Ionicons name="checkmark-circle" size={18} color="#4CAF50" />
                          <Text style={[styles.statusTextSimple, styles.statusTextAvailable]}>
                            {t('hostBookings.available')}
                          </Text>
                        </View>
                      ) : item.isCurrentlyOccupied ? (
                        <View style={styles.statusRow}>
                          <Ionicons name="time" size={18} color="#e67e22" />
                          <Text style={[styles.statusTextSimple, styles.statusTextOccupied]}>
                            {t('hostBookings.occupied')}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.statusRow}>
                          <Ionicons name="calendar-outline" size={18} color="#666" />
                          <Text style={styles.statusTextSimple}>
                            {item.stats.total} {item.stats.total > 1 ? t('hostBookings.reservations') : t('hostBookings.reservation')}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#ccc" style={styles.chevronIcon} />
                </TouchableOpacity>
                );
              }}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={handleRefresh}
                  colors={['#e67e22']}
                  tintColor="#e67e22"
                />
              }
              contentContainerStyle={[styles.listContainer, TAB_BAR_SPACE_STYLE]}
            />
          )}
        </>
      ) : (
        // Vue détaillée des réservations d'une propriété
        <>
          {/* En-tête avec bouton retour */}
          <View style={styles.propertyHeader}>
            <TouchableOpacity
              style={styles.backToPropertiesButton}
              onPress={() => {
                setSelectedPropertyId(null);
                setSelectedFilter('all');
              }}
            >
              <Ionicons name="arrow-back" size={20} color="#e67e22" />
              <Text style={styles.backToPropertiesText}>{t('hostBookings.backToProperties')}</Text>
            </TouchableOpacity>
          </View>

          {/* Informations de la propriété */}
          {selectedProperty && (() => {
            const headerCoverUri = getHostPropertyCoverUri(selectedProperty.property);
            return (
            <View style={styles.selectedPropertyInfo}>
              <View style={styles.selectedPropertyImageContainer}>
                <MediaThumb
                  uri={headerCoverUri}
                  style={styles.selectedPropertyImage}
                  resizeMode="cover"
                  isVideo={isVideoUrl(headerCoverUri)}
                />
              </View>
              <View style={styles.selectedPropertyDetails}>
                <Text style={styles.selectedPropertyTitle}>
                  {selectedProperty.property?.title || t('messages.property')}
                </Text>
                <Text style={styles.selectedPropertyLocation}>
                  {selectedProperty.property?.location?.name || selectedProperty.property?.locations?.name || t('hostBookings.unknownLocation')}
                </Text>
              </View>
            </View>
            );
          })()}

          {/* Filtres */}
          <View style={styles.filtersContainer}>
            <ScrollView 
              horizontal 
              showsHorizontalScrollIndicator={false} 
              contentContainerStyle={styles.filtersScrollContent}
            >
              {[
                { key: 'all', label: t('bookings.all') },
                { key: 'in_progress', label: t('hostBookings.inProgress') },
                { key: 'pending', label: t('hostBookings.pending') },
                { key: 'confirmed', label: t('hostBookings.confirmed') },
                { key: 'cancelled', label: t('hostBookings.cancelled') },
                { key: 'completed', label: t('hostBookings.completed') },
              ].map((filter) => (
                <TouchableOpacity
                  key={filter.key}
                  style={[
                    styles.filterButton,
                    selectedFilter === filter.key && styles.filterButtonActive,
                  ]}
                  onPress={() => setSelectedFilter(filter.key as any)}
                >
                  <Text
                    style={[
                      styles.filterButtonText,
                      selectedFilter === filter.key && styles.filterButtonTextActive,
                    ]}
                  >
                    {filter.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Liste des réservations */}
          {loading && !refreshing ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#e67e22" />
              <Text style={styles.loadingText}>{t('hostBookings.loading')}</Text>
            </View>
          ) : (
            <FlatList
              data={selectedPropertyBookings}
              renderItem={renderBookingCard}
              keyExtractor={(item) => item.id}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={handleRefresh}
                  colors={['#e67e22']}
                  tintColor="#e67e22"
                />
              }
              ListEmptyComponent={() => {
                const neverBooked = (selectedProperty?.stats?.total ?? 0) === 0;
                return (
                <View style={styles.emptyContainer}>
                  <Ionicons 
                    name="calendar-outline"
                    size={64} 
                    color="#ccc" 
                  />
                  <Text style={styles.emptyTitle}>
                    {neverBooked
                      ? t('hostBookings.propertyAvailable') 
                      : t('hostBookings.noBookings')
                    }
                  </Text>
                  <Text style={styles.emptySubtitle}>
                    {neverBooked
                      ? t('hostBookings.propertyAvailableDesc')
                      : selectedFilter === 'all' 
                        ? t('hostBookings.noBookingsForProperty')
                        : t('hostBookings.noBookingsForPropertyStatus', { status: getStatusText(selectedFilter).toLowerCase() })
                    }
                  </Text>
                </View>
                );
              }}
              contentContainerStyle={[styles.listContainer, TAB_BAR_SPACE_STYLE]}
            />
          )}
        </>
      )}

      {selectedBookingForCancellation && (
        <CancellationDialog
          visible={cancellationDialogVisible}
          onClose={() => {
            setCancellationDialogVisible(false);
            setSelectedBookingForCancellation(null);
          }}
          booking={{
            id: selectedBookingForCancellation.id,
            check_in_date: selectedBookingForCancellation.check_in_date,
            check_out_date: selectedBookingForCancellation.check_out_date,
            total_price: selectedBookingForCancellation.total_price,
            status: selectedBookingForCancellation.status,
            payment_method: selectedBookingForCancellation.payment_method,
            property: {
              title: selectedBookingForCancellation.properties?.title || 'Propriété',
              price_per_night: selectedBookingForCancellation.properties?.price_per_night || 0,
              cancellation_policy: selectedBookingForCancellation.properties?.cancellation_policy ?? null,
            },
          }}
          onCancelled={() => {
            loadBookings();
            setCancellationDialogVisible(false);
            setSelectedBookingForCancellation(null);
          }}
        />
      )}

      {selectedBookingForReview && (
        <GuestReviewModal
          visible={guestReviewModalVisible}
          onClose={() => {
            setGuestReviewModalVisible(false);
            setSelectedBookingForReview(null);
          }}
          bookingId={selectedBookingForReview.id}
          guestId={selectedBookingForReview.guest_id}
          guestName={selectedBookingForReview.guest_profile 
            ? `${selectedBookingForReview.guest_profile.first_name} ${selectedBookingForReview.guest_profile.last_name}`.trim() 
            : 'Invité'}
          propertyId={selectedBookingForReview.properties?.id || ''}
          onReviewSubmitted={() => {
            loadBookings();
            setGuestReviewModalVisible(false);
            setSelectedBookingForReview(null);
          }}
        />
      )}

      <GuestProfileModal
        visible={guestProfileModalVisible}
        onClose={() => {
          setGuestProfileModalVisible(false);
          setSelectedGuestId(null);
        }}
        guestId={selectedGuestId || ''}
      />

      <HostBookingDetailsModal
        visible={bookingDetailsModalVisible}
        onClose={() => {
          setBookingDetailsModalVisible(false);
          setSelectedBookingForDetails(null);
        }}
        booking={selectedBookingForDetails}
      />

      {messageModalData && (
        <SimpleMessageModal
          visible={messageModalVisible}
          onClose={() => {
            setMessageModalVisible(false);
            setMessageModalData(null);
          }}
          bookingId={messageModalData.bookingId}
          propertyId={messageModalData.propertyId}
          otherParticipant={messageModalData.otherParticipant}
        />
      )}

      <HostCancellationDialog
        visible={hostCancellationDialogVisible}
        onClose={() => {
          setHostCancellationDialogVisible(false);
          setSelectedBookingForHostCancellation(null);
        }}
        booking={selectedBookingForHostCancellation}
        onCancelled={() => {
          loadBookings();
          setHostCancellationDialogVisible(false);
          setSelectedBookingForHostCancellation(null);
        }}
      />
    </SafeAreaView>
  );
};

const { width } = Dimensions.get('window');
const isSmallScreen = width < 375; // iPhone SE, iPhone 8, etc.

const styles = StyleSheet.create({
  cohostNote: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 10,
  },
  cohostBadge: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: '#fff',
  },
  cohostBadgeText: {
    fontSize: 11,
    fontWeight: '500',
    color: '#475569',
  },
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  placeholder: {
    width: 40,
  },
  filtersContainer: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  filtersScrollContent: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    alignItems: 'center',
  },
  filterButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    marginRight: 12,
    backgroundColor: '#f8f9fa',
    minWidth: 80,
    alignItems: 'center',
  },
  filterButtonActive: {
    backgroundColor: '#e67e22',
  },
  filterButtonText: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
    textAlign: 'center',
  },
  filterButtonTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#666',
  },
  listContainer: {
    padding: 20,
  },
  bookingCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  bookingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  propertyInfo: {
    flexDirection: 'row',
    flex: 1,
  },
  propertyImage: {
    width: 60,
    height: 60,
    borderRadius: 8,
    marginRight: 12,
  },
  propertyImagePlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 8,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  propertyDetails: {
    flex: 1,
  },
  propertyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginBottom: 4,
    gap: 6,
  },
  propertyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    flex: 1,
  },
  occupiedIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e67e22',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    gap: 4,
  },
  occupiedIndicatorText: {
    fontSize: 10,
    color: '#fff',
    fontWeight: '600',
  },
  propertyLocation: {
    fontSize: 14,
    color: '#666',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 12,
    color: '#fff',
    fontWeight: '600',
  },
  bookingDetails: {
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  detailText: {
    fontSize: 14,
    color: '#666',
    marginLeft: 8,
  },
  overviewFinancialRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  overviewChipDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  overviewChipDangerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#991b1b',
  },
  overviewChipWarn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  overviewChipWarnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#92400e',
  },
  messageContainer: {
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  messageLabel: {
    fontSize: 12,
    color: '#666',
    fontWeight: '600',
    marginBottom: 4,
  },
  messageText: {
    fontSize: 14,
    color: '#333',
    lineHeight: 20,
  },
  contactButtonContainer: {
    marginTop: 12,
    flexDirection: 'row',
    gap: 8,
  },
  viewProfileButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2563eb',
    backgroundColor: '#eff6ff',
    gap: 6,
  },
  viewProfileButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563eb',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButtonsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: isSmallScreen ? 6 : 8,
    marginTop: 8,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: isSmallScreen ? 6 : 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2E7D32',
    backgroundColor: '#fff',
    flex: 1,
    minWidth: isSmallScreen ? 75 : 100,
    justifyContent: 'center',
    flexShrink: 1,
  },
  contactButton: {
    borderColor: '#e67e22',
  },
  contactButtonText: {
    color: '#e67e22',
  },
  profileButton: {
    borderColor: '#2563eb',
  },
  profileButtonText: {
    color: '#2563eb',
  },
  cancelActionButton: {
    borderColor: '#e74c3c',
  },
  cancelActionButtonText: {
    color: '#e74c3c',
  },
  confirmButton: {
    backgroundColor: '#4CAF50',
    borderColor: '#4CAF50',
  },
  cancelButton: {
    backgroundColor: '#F44336',
    borderColor: '#F44336',
  },
  actionButtonText: {
    fontSize: isSmallScreen ? 11 : 14,
    color: '#2E7D32',
    fontWeight: '500',
    marginLeft: isSmallScreen ? 3 : 4,
    flexShrink: 1,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 16,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    lineHeight: 24,
  },
  exploreButton: {
    backgroundColor: '#e67e22',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 20,
  },
  exploreButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  sectionHeader: {
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  sectionHeaderContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    flex: 1,
  },
  sectionSubtitle: {
    fontSize: 14,
    color: '#666',
    marginLeft: 28,
  },
  propertyCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    marginHorizontal: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  propertyCardOccupied: {
    borderWidth: 2,
    borderColor: '#e67e22',
    backgroundColor: '#fff5e6',
  },
  propertyCardImageContainer: {
    width: 120,
    height: 120,
    backgroundColor: '#f0f0f0',
    borderRadius: 8,
    overflow: 'hidden',
    position: 'relative',
  },
  unseenDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#ef4444',
    borderWidth: 2,
    borderColor: '#fff',
    zIndex: 2,
  },
  propertyCardImage: {
    width: '100%',
    height: '100%',
  },
  propertyCardContent: {
    flex: 1,
    padding: 12,
  },
  propertyCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
  },
  propertyCardTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 8,
  },
  unseenDotInline: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ef4444',
  },
  propertyCardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    flex: 1,
  },
  propertyCardBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 4,
    maxWidth: '45%',
  },
  pendingBadgeSmall: {
    backgroundColor: '#ef4444',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 10,
  },
  pendingBadgeSmallText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#fff',
  },
  upcomingBadgeSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563eb',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 10,
    gap: 4,
  },
  upcomingBadgeSmallText: {
    fontSize: 10,
    color: '#fff',
    fontWeight: '600',
  },
  upcomingLineText: {
    fontSize: 12,
    color: '#1d4ed8',
    fontWeight: '500',
    marginBottom: 4,
  },
  occupiedBadgeSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e67e22',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 10,
    gap: 4,
  },
  occupiedBadgeSmallText: {
    fontSize: 10,
    color: '#fff',
    fontWeight: '600',
  },
  availableBadgeSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4CAF50',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 10,
    gap: 4,
  },
  availableBadgeSmallText: {
    fontSize: 10,
    color: '#fff',
    fontWeight: '600',
  },
  propertyCardLocation: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  statusInfo: {
    marginTop: 4,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusTextSimple: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  statusTextAvailable: {
    color: '#4CAF50',
    fontWeight: '600',
  },
  statusTextOccupied: {
    color: '#e67e22',
    fontWeight: '600',
  },
  chevronIcon: {
    marginRight: 12,
    alignSelf: 'center',
  },
  reviewButtonContainer: {
    marginTop: 12,
  },
  reviewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFA500',
    backgroundColor: '#fff',
    gap: 8,
  },
  reviewButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFA500',
  },
  cancelButtonContainer: {
    marginTop: 12,
  },
  cancelBookingButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e74c3c',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    gap: 8,
  },
  cancelBookingButtonText: {
    color: '#e74c3c',
    fontSize: 14,
    fontWeight: '600',
  },
  propertyHeader: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  backToPropertiesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backToPropertiesText: {
    fontSize: 16,
    color: '#e67e22',
    fontWeight: '600',
  },
  selectedPropertyInfo: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
    padding: 20,
    flexDirection: 'row',
    gap: 15,
  },
  selectedPropertyImageContainer: {
    width: 100,
    height: 100,
    borderRadius: 12,
    backgroundColor: '#f0f0f0',
    overflow: 'hidden',
  },
  selectedPropertyImage: {
    width: '100%',
    height: '100%',
  },
  selectedPropertyDetails: {
    flex: 1,
    justifyContent: 'center',
  },
  selectedPropertyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 6,
  },
  selectedPropertyLocation: {
    fontSize: 14,
    color: '#666',
  },
  retryButton: {
    backgroundColor: '#e67e22',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 20,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  modificationRequestOnBooking: {
    marginTop: 12,
    marginBottom: 8,
  },
});

export default HostBookingsScreen;
