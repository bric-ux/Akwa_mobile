import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  Linking,
  AppState,
  AppStateStatus,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Property } from '../types';
import { useBookings } from '../hooks/useBookings';
import { useAuth } from '../services/AuthContext';
import { calculateFinalPrice } from '../hooks/usePricing';
import { useEmailService } from '../hooks/useEmailService';
import { useIdentityVerification } from '../hooks/useIdentityVerification';
import BookingIdentityAlert from './BookingIdentityAlert';
import { supabase } from '../services/supabase';
import { createCheckoutSession, checkPaymentStatus, PAYMENT_REVIEW_MESSAGE } from '../services/cardPaymentService';
import { createWaveCheckoutSession, openWavePayment } from '../services/wavePaymentService';
import { getCommissionRates } from '../lib/commissions';
import CardPaymentSuccessView from './CardPaymentSuccessView';
import AvailabilityCalendar from './AvailabilityCalendar';
import { getAveragePriceForPeriod, getPriceForDate } from '../utils/priceCalculator';
import { useLanguage } from '../contexts/LanguageContext';
import { promoErrorMessage, quotePromo, reservePromo } from '../services/promoCodes';
import { useSearchDatesContext } from '../contexts/SearchDatesContext';
import { useCurrency } from '../hooks/useCurrency';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation } from '@react-navigation/native';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import GroupSharesEditor from './GroupSharesEditor';
import PlanVehiclePicker from './PlanVehiclePicker';
import { findPlanVehicles, type PlanVehicle } from '../services/planVehicles';
import { useVehicleBookings } from '../hooks/useVehicleBookings';
import {
  GROUP_MIN_SHARE,
  createGroupPayment,
  equalShares,
  groupSharesError,
  paymentUrl,
  type GroupPayMethod,
  type GroupShareInput,
} from '../services/groupPaymentService';

interface BookingModalProps {
  visible: boolean;
  onClose: () => void;
  property: Property;
  initialCheckIn?: string;
  initialCheckOut?: string;
  initialAdults?: number;
  initialChildren?: number;
  initialBabies?: number;
  onDatesChange?: (dates: { checkIn?: string; checkOut?: string; adults?: number; children?: number; babies?: number }) => void;
  /** Le Plan : voiture à présélectionner (choisie sur la fiche logement ou venant d'une fiche voiture). */
  initialPlanVehicleId?: string | null;
  /** « Monte ton Plan » : ouvrir directement en cagnotte partagée à N. */
  initialGroupShares?: number | null;
  /** Plan partagé par code : la cagnotte créée y est rattachée. */
  planShareCode?: string | null;
  /** Voyage de groupe : une part par membre (liée à son compte), cagnotte rattachée au voyage. */
  trip?: { id: string; members: { user_id: string; first_name: string }[] } | null;
}

const BookingModal: React.FC<BookingModalProps> = ({ 
  visible, 
  onClose, 
  property,
  initialCheckIn,
  initialCheckOut,
  initialAdults,
  initialChildren,
  initialBabies,
  onDatesChange,
  initialPlanVehicleId,
  initialGroupShares,
  planShareCode,
  trip,
}) => {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const { currency, rates, formatPrice: formatPriceCurrency, formatPriceForPayment, changeCurrency } = useCurrency();
  const { createBooking, loading } = useBookings();
  const { sendBookingRequestSent, sendBookingRequest } = useEmailService();
  const { hasUploadedIdentity, isVerified, verificationStatus, loading: identityLoading } = useIdentityVerification();
  const { dates: contextDates, setDates: saveSearchDates } = useSearchDatesContext();
  
  const [checkIn, setCheckIn] = useState<Date | null>(null);
  const [checkOut, setCheckOut] = useState<Date | null>(null);
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [infants, setInfants] = useState(0);
  const [message, setMessage] = useState('');
  const [showCalendar, setShowCalendar] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'card' | 'wave' | 'cash' | null>(null);
  const [paymentPlan, setPaymentPlan] = useState<'full' | 'split'>('full');
  /** Payer à plusieurs (cagnotte, parts payées par Wave ou carte). */
  const [payTogether, setPayTogether] = useState(false);
  const [groupMethod, setGroupMethod] = useState<GroupPayMethod>('wave');
  /** Le Plan : voiture avec chauffeur ajoutée à la cagnotte. */
  const [planVehicle, setPlanVehicle] = useState<PlanVehicle | null>(null);
  const [planOptions, setPlanOptions] = useState<PlanVehicle[] | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const { createBooking: quoteVehicle } = useVehicleBookings();
  const [groupShares, setGroupShares] = useState<GroupShareInput[]>([]);
  const navigation = useNavigation<any>();
  const { flags: featureFlags } = useFeatureFlags();
  const [effectivePrice, setEffectivePrice] = useState<number | null>(null);
  const [priceFailed, setPriceFailed] = useState(false);
  const [priceAttempt, setPriceAttempt] = useState(0);
  const [todayPrice, setTodayPrice] = useState<number | null>(null);
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherDiscount, setVoucherDiscount] = useState<{
    valid: boolean;
    discountPercentage?: number;
    discountAmount?: number;
    error?: string;
    /** Code de campagne (influenceur) : remise fixe calculée par le serveur, payée par AkwaHome. */
    isPromo?: boolean;
    promoCode?: string;
  } | null>(null);
  const [validatingVoucher, setValidatingVoucher] = useState(false);
  const [showPaymentMethodModal, setShowPaymentMethodModal] = useState(false);
  const [openingStripe, setOpeningStripe] = useState(false);
  const [pendingStripeBookingId, setPendingStripeBookingId] = useState<string | null>(null);
  const [pendingStripeCheckoutToken, setPendingStripeCheckoutToken] = useState<string | null>(null);
  const [pendingWaveCheckoutToken, setPendingWaveCheckoutToken] = useState<string | null>(null);
  const [pendingStripeStartedAt, setPendingStripeStartedAt] = useState<number | null>(null);
  const [stripeTimeLeftSec, setStripeTimeLeftSec] = useState(0);
  const [checkingStripeStatus, setCheckingStripeStatus] = useState(false);
  const [showCardPaymentSuccess, setShowCardPaymentSuccess] = useState(false);
  const [cardPaymentSuccessSubtitle, setCardPaymentSuccessSubtitle] = useState<string>('');
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const lastInitialGuestsRef = useRef<{ adults?: number; children?: number; babies?: number } | null>(null);
  const STRIPE_PENDING_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

  const totalGuests = adults + children + infants;

  // Fonction pour normaliser une date à minuit (évite les problèmes de fuseau horaire)
  const normalizeDate = (date: Date): Date => {
    const normalized = new Date(date);
    normalized.setHours(0, 0, 0, 0);
    return normalized;
  };

  // Fonction pour formater une date sans problème de fuseau horaire
  const formatDateDisplay = (date: Date): string => {
    const normalized = normalizeDate(date);
    const year = normalized.getFullYear();
    const month = String(normalized.getMonth() + 1).padStart(2, '0');
    const day = String(normalized.getDate()).padStart(2, '0');
    return `${day}/${month}/${year}`;
  };

  // Fonction pour formater une date en string ISO sans problème de fuseau horaire (YYYY-MM-DD)
  const formatDateToISOString = (date: Date): string => {
    const normalized = normalizeDate(date);
    const year = normalized.getFullYear();
    const month = String(normalized.getMonth() + 1).padStart(2, '0');
    const day = String(normalized.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const calculateNights = () => {
    if (!checkIn || !checkOut) return 0;
    const diffTime = checkOut.getTime() - checkIn.getTime();
    // Arrondi : un changement d'heure ne doit pas ajouter une nuit.
    return Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)));
  };

  // Initialiser les valeurs depuis les props OU le context quand le modal s'ouvre
  // Priorité aux props (dates de la route), sinon utiliser le context
  useEffect(() => {
    if (visible) {
      // Utiliser les props en priorité, sinon le context
      const checkInToUse = initialCheckIn || contextDates.checkIn;
      const checkOutToUse = initialCheckOut || contextDates.checkOut;
      const adultsToUse = initialAdults !== undefined ? initialAdults : (contextDates.adults || 1);
      const childrenToUse = initialChildren !== undefined ? initialChildren : (contextDates.children || 0);
      const babiesToUse = initialBabies !== undefined ? initialBabies : (contextDates.babies || 0);
      
      if (__DEV__) console.log('📅 BookingModal - useEffect déclenché:', { 
        visible,
        initialCheckIn, 
        initialCheckOut,
        initialAdults,
        initialChildren,
        initialBabies,
        contextCheckIn: contextDates.checkIn,
        contextCheckOut: contextDates.checkOut,
        contextAdults: contextDates.adults,
        contextChildren: contextDates.children,
        contextBabies: contextDates.babies,
        checkInToUse,
        checkOutToUse,
        adultsToUse,
        childrenToUse,
        babiesToUse,
      });
      
      // Initialiser avec les valeurs finales - normaliser les dates pour éviter les problèmes de fuseau horaire
      if (checkInToUse) {
        try {
          // Parser la date en utilisant les composants pour éviter les problèmes de fuseau horaire
          let initialDate: Date;
          if (typeof checkInToUse === 'string' && checkInToUse.includes('-')) {
            // Format ISO (YYYY-MM-DD) - parser manuellement pour éviter UTC
            const [year, month, day] = checkInToUse.split('-').map(Number);
            initialDate = new Date(year, month - 1, day);
          } else {
            initialDate = new Date(checkInToUse);
          }
          
          if (!isNaN(initialDate.getTime())) {
            const normalizedDate = normalizeDate(initialDate);
            setCheckIn(normalizedDate);
            if (__DEV__) console.log('✅ CheckIn initialisé:', normalizedDate);
          } else {
            if (__DEV__) console.log('❌ Date checkIn invalide:', checkInToUse);
            setCheckIn(null);
          }
        } catch (e) {
          console.error('❌ Erreur parsing checkIn:', e);
          setCheckIn(null);
        }
      } else {
        if (__DEV__) console.log('⚠️ Pas de checkIn disponible');
        setCheckIn(null);
      }
      
      if (checkOutToUse) {
        try {
          // Parser la date en utilisant les composants pour éviter les problèmes de fuseau horaire
          let initialDate: Date;
          if (typeof checkOutToUse === 'string' && checkOutToUse.includes('-')) {
            // Format ISO (YYYY-MM-DD) - parser manuellement pour éviter UTC
            const [year, month, day] = checkOutToUse.split('-').map(Number);
            initialDate = new Date(year, month - 1, day);
          } else {
            initialDate = new Date(checkOutToUse);
          }
          
          if (!isNaN(initialDate.getTime())) {
            const normalizedDate = normalizeDate(initialDate);
            setCheckOut(normalizedDate);
            if (__DEV__) console.log('✅ CheckOut initialisé:', normalizedDate);
          } else {
            if (__DEV__) console.log('❌ Date checkOut invalide:', checkOutToUse);
            setCheckOut(null);
          }
        } catch (e) {
          console.error('❌ Erreur parsing checkOut:', e);
          setCheckOut(null);
        }
      } else {
        if (__DEV__) console.log('⚠️ Pas de checkOut disponible');
        setCheckOut(null);
      }
      
      // Ne réinitialiser les voyageurs que si les valeurs initiales ont changé
      // Cela permet à l'utilisateur de modifier les valeurs sans qu'elles soient réinitialisées
      const currentInitialGuests = {
        adults: initialAdults !== undefined ? initialAdults : (contextDates.adults || 1),
        children: initialChildren !== undefined ? initialChildren : (contextDates.children || 0),
        babies: initialBabies !== undefined ? initialBabies : (contextDates.babies || 0),
      };
      
      // Si c'est la première fois ou si les valeurs initiales ont changé, réinitialiser
      const hasInitialGuestsChanged = 
        !lastInitialGuestsRef.current ||
        lastInitialGuestsRef.current.adults !== currentInitialGuests.adults ||
        lastInitialGuestsRef.current.children !== currentInitialGuests.children ||
        lastInitialGuestsRef.current.babies !== currentInitialGuests.babies;
      
      if (hasInitialGuestsChanged) {
        setAdults(adultsToUse);
        setChildren(childrenToUse);
        setInfants(babiesToUse);
        lastInitialGuestsRef.current = currentInitialGuests;
        if (__DEV__) console.log('✅ Voyageurs initialisés:', { adultsToUse, childrenToUse, babiesToUse });
      } else {
        if (__DEV__) console.log('ℹ️ Voyageurs non réinitialisés (valeurs initiales inchangées, l\'utilisateur peut modifier)');
      }
    }
  }, [visible, initialCheckIn, initialCheckOut, initialAdults, initialChildren, initialBabies, contextDates.checkIn, contextDates.checkOut, contextDates.adults, contextDates.children, contextDates.babies]);

  // Fonction helper pour sauvegarder les dates
  const saveDates = useCallback((checkInDate?: Date | null, checkOutDate?: Date | null, adultsCount?: number, childrenCount?: number, babiesCount?: number) => {
    const checkInStr = checkInDate ? formatDateToISOString(checkInDate) : undefined;
    const checkOutStr = checkOutDate ? formatDateToISOString(checkOutDate) : undefined;
    
    const datesToSave = {
      checkIn: checkInStr,
      checkOut: checkOutStr,
      adults: adultsCount !== undefined ? adultsCount : adults,
      children: childrenCount !== undefined ? childrenCount : children,
      babies: babiesCount !== undefined ? babiesCount : infants,
    };
    
    if (__DEV__) console.log('📅 BookingModal - saveDates appelé avec:', {
      checkInDate,
      checkOutDate,
      checkInStr,
      checkOutStr,
      datesToSave,
    });
    
    // Sauvegarder dans AsyncStorage
    saveSearchDates(datesToSave);
    
    // Notifier le parent (PropertyDetailsScreen)
    if (onDatesChange) {
      if (__DEV__) console.log('📅 BookingModal - Appel de onDatesChange avec:', datesToSave);
      onDatesChange(datesToSave);
    } else {
      if (__DEV__) console.log('⚠️ BookingModal - onDatesChange n\'est pas défini!');
    }
  }, [adults, children, infants, saveSearchDates, onDatesChange]);

  // Prix réel des nuits choisies. Tant qu'il n'est pas connu, la réservation reste bloquée :
  // ne jamais vendre au prix de base une nuit à prix spécial.
  useEffect(() => {
    setEffectivePrice(null);
    setPriceFailed(false);
    if (!checkIn || !checkOut || !property.id) return;
    let cancelled = false;
    getAveragePriceForPeriod(property.id, checkIn, checkOut, property.price_per_night || 0, true)
      .then((price) => {
        if (!cancelled) setEffectivePrice(price);
      })
      .catch((error) => {
        console.error('Error loading effective price:', error);
        if (!cancelled) setPriceFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [checkIn, checkOut, property.id, property.price_per_night, priceAttempt]);

  // En-tête : prix du jour tant que les dates ne sont pas choisies.
  useEffect(() => {
    let cancelled = false;
    setTodayPrice(null);
    void getPriceForDate(property.id, new Date(), property.price_per_night || 0).then((price) => {
      if (!cancelled) setTodayPrice(price);
    });
    return () => {
      cancelled = true;
    };
  }, [property.id, property.price_per_night]);

  // Sauvegarder les dates et voyageurs quand ils changent
  // Utiliser un ref pour éviter les sauvegardes multiples
  const lastSavedRef = useRef<string>('');
  
  useEffect(() => {
    // Ne sauvegarder que si on a au moins une date ET que le modal est visible
    if (visible && (checkIn || checkOut)) {
      // Utiliser formatDateToISOString pour la clé de comparaison aussi
      const checkInKey = checkIn ? formatDateToISOString(checkIn) : '';
      const checkOutKey = checkOut ? formatDateToISOString(checkOut) : '';
      const key = `${checkInKey}_${checkOutKey}_${adults}_${children}_${infants}`;
      
      // Ne sauvegarder que si les valeurs ont changé
      if (lastSavedRef.current !== key) {
        if (__DEV__) console.log('📅 BookingModal - Sauvegarde des dates (valeurs changées)');
        lastSavedRef.current = key;
        
        // Sauvegarder directement sans passer par saveDates pour éviter la boucle
        // Utiliser formatDateToISOString pour éviter les problèmes de fuseau horaire
        const checkInStr = checkIn ? formatDateToISOString(checkIn) : undefined;
        const checkOutStr = checkOut ? formatDateToISOString(checkOut) : undefined;
        const datesToSave = {
          checkIn: checkInStr,
          checkOut: checkOutStr,
          adults,
          children,
          babies: infants,
        };
        saveSearchDates(datesToSave);
        if (onDatesChange) {
          onDatesChange(datesToSave);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkIn, checkOut, adults, children, infants, visible]);

  // Fonction pour valider le code promotionnel
  const validateVoucherCode = async (code: string) => {
    if (!code || !code.trim()) {
      setVoucherDiscount(null);
      return;
    }

    if (!user) {
      setVoucherDiscount({
        valid: false,
        error: t('booking.voucherLoginRequired')
      });
      return;
    }

    setValidatingVoucher(true);
    try {
      const { data, error } = await supabase
        .from('user_discount_vouchers')
        .select('*')
        .eq('voucher_code', code.toUpperCase().trim())
        .eq('user_id', user.id)
        .eq('status', 'active')
        .single();

      if (error || !data) {
        // Pas un bon de parrainage : on essaie un code de campagne (influenceur).
        const base = calculateTotal();
        if (!checkIn || !checkOut || !base.nights || !base.amountBeforeCodes) {
          setVoucherDiscount({ valid: false, error: promoErrorMessage({ ok: false, error: 'dates_required' }, language) });
          return;
        }
        const quote = await quotePromo(code, base.amountBeforeCodes, base.nights);
        if (!quote.ok) {
          setVoucherDiscount({
            valid: false,
            error: quote.error === 'invalid' ? t('booking.voucherInvalid') : promoErrorMessage(quote, language),
          });
          return;
        }
        setVoucherDiscount({
          valid: true,
          discountAmount: quote.discountAmount,
          isPromo: true,
          promoCode: quote.code,
        });
        return;
      }

      // Vérifier si le code a expiré
      if (data.valid_until && new Date(data.valid_until) < new Date()) {
        setVoucherDiscount({
          valid: false,
          error: t('booking.voucherExpired')
        });
        return;
      }

      // Code valide
      setVoucherDiscount({
        valid: true,
        discountPercentage: data.discount_percentage,
        discountAmount: data.discount_amount
      });
    } catch (error) {
      console.error('Error validating voucher:', error);
      setVoucherDiscount({
        valid: false,
          error: t('booking.voucherValidateError')
      });
    } finally {
      setValidatingVoucher(false);
    }
  };

  // Valider le code quand il change
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (voucherCode.trim()) {
        validateVoucherCode(voucherCode);
      } else {
        setVoucherDiscount(null);
      }
    }, 500); // Debounce de 500ms

    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voucherCode, user?.id]);

  const calculateTotal = () => {
    const nights = calculateNights();
    // Utiliser le prix effectif (moyenne des prix dynamiques) si disponible, sinon le prix de base
    const basePrice = effectivePrice !== null ? effectivePrice : (property.price_per_night || 0);
    
    // Configuration de réduction normale
    const discountConfig = {
      enabled: property.discount_enabled || false,
      minNights: property.discount_min_nights || null,
      percentage: property.discount_percentage || null
    };
    
    // Configuration de réduction longue durée
    const longStayDiscountConfig = property.long_stay_discount_enabled ? {
      enabled: property.long_stay_discount_enabled || false,
      minNights: property.long_stay_discount_min_nights || null,
      percentage: property.long_stay_discount_percentage || null
    } : undefined;
    
    if (__DEV__) console.log('🔍 Calcul des prix:', {
      basePrice,
      nights,
      discountConfig,
      longStayDiscountConfig,
      property: {
        discount_enabled: property.discount_enabled,
        discount_min_nights: property.discount_min_nights,
        discount_percentage: property.discount_percentage,
        long_stay_discount_enabled: property.long_stay_discount_enabled,
        long_stay_discount_min_nights: property.long_stay_discount_min_nights,
        long_stay_discount_percentage: property.long_stay_discount_percentage
      }
    });
    
    const isCardPayment = selectedPaymentMethod === 'card';
    const pricing = calculateFinalPrice(basePrice, nights, discountConfig, {
      cleaning_fee: property.cleaning_fee,
      service_fee: property.service_fee,
      taxes: property.taxes,
      free_cleaning_min_days: property.free_cleaning_min_days
    }, longStayDiscountConfig, 'property', currency, isCardPayment);
    
    // Appliquer la réduction du code promotionnel si valide
    let finalTotal = pricing.finalTotal;
    let voucherDiscountAmount = 0;
    // Remise d'un code de campagne : gardée à part (hors réduction hôte, hors net hôte).
    let promoDiscountAmount = 0;
    const amountBeforeCodes = pricing.finalTotal;
    
    if (voucherDiscount?.valid && voucherDiscount.isPromo) {
      promoDiscountAmount = Math.max(0, Math.min(voucherDiscount.discountAmount || 0, finalTotal - 100));
      finalTotal = finalTotal - promoDiscountAmount;
    } else if (voucherDiscount?.valid && voucherDiscount.discountPercentage) {
      // Calculer la réduction sur le total (après toutes les autres réductions)
      voucherDiscountAmount = Math.round(finalTotal * (voucherDiscount.discountPercentage / 100));
      finalTotal = finalTotal - voucherDiscountAmount;
    } else if (voucherDiscount?.valid && voucherDiscount.discountAmount) {
      // Réduction fixe
      voucherDiscountAmount = voucherDiscount.discountAmount;
      finalTotal = Math.max(0, finalTotal - voucherDiscountAmount);
    }
    
    if (__DEV__) console.log('💰 Résultat du calcul:', {
      pricing,
      fees,
      finalTotal,
      voucherDiscountAmount
    });
    
    return {
      nights,
      pricing: pricing.pricing,
      fees: pricing.fees,
      finalTotal,
      voucherDiscountAmount,
      voucherApplied: (voucherDiscount?.valid && !voucherDiscount.isPromo) || false,
      promoDiscountAmount,
      amountBeforeCodes,
    };
  };

  const formatDateForAPI = (date: Date) => {
    // Normaliser la date avant de la formater pour éviter les problèmes de fuseau horaire
    const normalized = normalizeDate(date);
    return formatDateToISOString(normalized);
  };

  const handleSubmit = async () => {
    if (!user) {
      // Connexion demandée en cours de route : on revient sur la fiche, fenêtre rouverte, même saisie.
      onClose();
      navigation.navigate('Auth', {
        returnTo: 'PropertyDetails',
        returnParams: {
          propertyId: property.id,
          checkIn: checkIn ? formatDateForAPI(checkIn) : undefined,
          checkOut: checkOut ? formatDateForAPI(checkOut) : undefined,
          adults,
          children,
          babies: infants,
          openBookingModal: true,
          planVehicleId: planVehicle?.id ?? undefined,
        },
      });
      return;
    }

    if (!checkIn || !checkOut) {
      Alert.alert(t('common.error'), t('booking.selectDatesRequired'));
      return;
    }

    const nights = calculateNights();
    const minimumNights = property.minimum_nights || 1;
    
    if (nights < minimumNights) {
      Alert.alert(
        t('booking.minNightsTitle'),
        t(minimumNights > 1 ? 'booking.minNightsDesc_other' : 'booking.minNightsDesc_one', {
          count: String(minimumNights),
        })
      );
      return;
    }

    if (totalGuests > (property.max_guests || 10)) {
      Alert.alert(
        t('common.error'),
        t('booking.maxGuestsExceeded', { count: String(property.max_guests || 10) })
      );
      return;
    }

    // Valider les informations de paiement
    if (!validatePaymentInfo()) {
      return;
    }

    if (effectivePrice === null) return;
    const pricing = calculateTotal();

    /**
     * Code de campagne : réservé juste avant le paiement / la réservation. Renvoie false (et
     * prévient le voyageur) si le code ne s'applique plus ou si la remise a changé.
     */
    const reservePromoIfAny = async (checkoutToken: string | null): Promise<boolean> => {
      if (!voucherDiscount?.valid || !voucherDiscount.isPromo || !voucherDiscount.promoCode) return true;
      const reserved = await reservePromo({
        code: voucherDiscount.promoCode,
        amount: pricing.amountBeforeCodes,
        nights: pricing.nights,
        propertyId: property.id,
        checkIn: formatDateForAPI(checkIn!),
        checkOut: formatDateForAPI(checkOut!),
        checkoutToken,
      });
      if (!reserved.ok) {
        const msg = promoErrorMessage(reserved, language);
        setVoucherDiscount({ valid: false, error: msg });
        Alert.alert(language === 'en' ? 'Promo code' : 'Code promo', msg, [{ text: t('common.ok') }]);
        return false;
      }
      if ((reserved.discountAmount || 0) !== pricing.promoDiscountAmount) {
        setVoucherDiscount({ ...voucherDiscount, discountAmount: reserved.discountAmount });
        Alert.alert(
          language === 'en' ? 'Promo code' : 'Code promo',
          language === 'en'
            ? 'The promo discount has changed. Check the total and confirm again.'
            : 'La remise du code promo a changé. Vérifiez le total puis confirmez à nouveau.',
          [{ text: t('common.ok') }]
        );
        return false;
      }
      return true;
    };
    const promoPayload =
      voucherDiscount?.valid && voucherDiscount.isPromo
        ? { promoCode: voucherDiscount.promoCode, promoDiscount: pricing.promoDiscountAmount }
        : {};
    const hostFeePercent = getCommissionRates('property', currency).hostFeePercent;
    const hostCommissionAmount = Math.round((pricing.pricing.totalPrice || 0) * (hostFeePercent / 100));
    const hostNetAmount =
      (pricing.pricing.totalPrice || 0) +
      (pricing.fees.cleaningFee || 0) +
      (pricing.fees.taxes || 0) -
      hostCommissionAmount;
    
    // Extraire discountAmount et discountApplied depuis pricing.pricing
    const propertyDiscountAmount = pricing.pricing.discountAmount || 0;
    const voucherDiscountAmount = pricing.voucherDiscountAmount || 0;
    const totalDiscountAmount = propertyDiscountAmount + voucherDiscountAmount;
    const discountApplied = pricing.pricing.discountApplied || pricing.voucherApplied || false;
    const originalTotal = pricing.pricing.originalTotal || pricing.finalTotal;
    
    if (__DEV__) console.log('🔍 [BookingModal] Données de réduction:', {
      propertyDiscountAmount,
      voucherDiscountAmount,
      totalDiscountAmount,
      discountApplied,
      originalTotal,
      finalTotal: pricing.finalTotal
    });

    // Payer à plusieurs : cagnotte créée par le serveur, l'organisateur paie sa part (Wave ou carte).
    // Le Plan payé seul : même circuit, avec une seule part.
    const soloPlan = !!planVehicle && !payTogether;
    if (soloPlan && selectedPaymentMethod !== 'wave' && selectedPaymentMethod !== 'card') {
      Alert.alert('Le Plan', 'Choisissez Wave ou carte bancaire pour payer le logement et la voiture.');
      return;
    }
    if (payTogether || soloPlan) {
      if (identityLoading) {
        Alert.alert(t('booking.identityChecking'), t('booking.identityCheckingDesc'));
        return;
      }
      if (!hasUploadedIdentity) {
        Alert.alert(t('booking.identityRequired'), t('booking.identityRequiredDesc'), [{ text: t('common.ok') }]);
        return;
      }
      if (!isVerified && verificationStatus !== 'pending') {
        Alert.alert(t('booking.identityPendingTitle'), t('booking.identityPendingDesc'), [{ text: t('common.ok') }]);
        return;
      }
      const shareError = soloPlan ? null : groupSharesError(pricing.finalTotal + (planVehicle?.quote.totalPrice ?? 0), groupShares);
      if (shareError) {
        Alert.alert('Parts à corriger', shareError);
        return;
      }
      try {
        setOpeningStripe(true);
        // Code promo : réservé pour la cagnotte (libéré si elle n'aboutit pas).
        const isPromo = !!(voucherDiscount?.valid && voucherDiscount.isPromo && voucherDiscount.promoCode);
        const promoToken = isPromo ? `gpromo_${Date.now()}_${Math.random().toString(36).slice(2, 10)}` : null;
        if (isPromo && !(await reservePromoIfAny(promoToken))) {
          setOpeningStripe(false);
          return;
        }
        const res = await createGroupPayment(
          {
            voucherCode: voucherDiscount?.valid && !isPromo ? voucherCode.trim() : undefined,
            promoCode: isPromo ? voucherDiscount!.promoCode : undefined,
            promoToken: promoToken ?? undefined,
            propertyId: property.id,
            checkInDate: formatDateForAPI(checkIn!),
            checkOutDate: formatDateForAPI(checkOut!),
            guestsCount: totalGuests,
            adultsCount: adults,
            childrenCount: children,
            infantsCount: infants,
            totalPrice: pricing.finalTotal,
            discountAmount: totalDiscountAmount,
            messageToHost: message.trim() || undefined,
          },
          soloPlan ? [{ label: 'Moi', amount: pricing.finalTotal + (planVehicle?.quote.totalPrice ?? 0) }] : groupShares,
          {
            method: soloPlan ? (selectedPaymentMethod === 'card' ? 'card' : 'wave') : groupMethod,
            bookingType: planVehicle ? 'plan' : 'property',
            vehicle: planVehicle ? { ...planVehicle.quote.bookingInsert, totalPrice: planVehicle.quote.totalPrice } : undefined,
            planShareCode,
            tripId: trip?.id ?? null,
          },
        );
        setOpeningStripe(false);
        onClose();
        navigation.navigate('GroupPayment', { code: res.code });
        const url = paymentUrl(res);
        if (res.method === 'card') await Linking.openURL(url);
        else await openWavePayment(url);
      } catch (groupErr) {
        setOpeningStripe(false);
        Alert.alert('Cagnotte', groupErr instanceof Error ? groupErr.message : 'Impossible de créer la cagnotte.');
      }
      return;
    }

    // Paiement par carte ou Wave (résidence) : pas de résa en base avant paiement → checkout session puis redirection
    if (selectedPaymentMethod === 'card') {
      if (identityLoading) {
        Alert.alert(t('booking.identityChecking'), t('booking.identityCheckingDesc'));
        return;
      }
      if (!hasUploadedIdentity) {
        Alert.alert(
          t('booking.identityRequired'),
          t('booking.identityRequiredDesc'),
          [{ text: t('common.ok') }]
        );
        return;
      }
      if (!isVerified && verificationStatus !== 'pending') {
        Alert.alert(
          t('booking.identityPendingTitle'),
          t('booking.identityPendingDesc'),
          [{ text: t('common.ok') }]
        );
        return;
      }

      // Paiement carte : en CFA (XOF) ou en EUR selon la devise choisie
      await runStripeCheckout(currency === 'EUR');
      return;
    }

    if (selectedPaymentMethod === 'wave') {
      if (currency !== 'XOF') {
        Alert.alert(
          t('booking.currencyRequired'),
          t('booking.waveCurrencyDesc'),
          [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('booking.switchToCfa'), onPress: async () => {
              await changeCurrency('XOF');
              Alert.alert(t('booking.currencyUpdated'), t('booking.currencyUpdatedDesc'));
            } },
          ]
        );
        return;
      }
      if (identityLoading) {
        Alert.alert(t('booking.identityChecking'), t('booking.identityCheckingDesc'));
        return;
      }
      if (!hasUploadedIdentity) {
        Alert.alert(
          t('booking.identityRequired'),
          t('booking.identityRequiredDesc'),
          [{ text: t('common.ok') }]
        );
        return;
      }
      if (!isVerified && verificationStatus !== 'pending') {
        Alert.alert(
          t('booking.identityPendingTitle'),
          t('booking.identityPendingDesc'),
          [{ text: t('common.ok') }]
        );
        return;
      }

      await runWaveCheckout();
      return;
    }

    async function runStripeCheckout(convertFcfaToEur: boolean) {
      try {
        setOpeningStripe(true);
        const checkoutToken = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
        if (!(await reservePromoIfAny(checkoutToken))) {
          setOpeningStripe(false);
          return;
        }
        const body: Record<string, unknown> = {
          ...promoPayload,
          checkout_token: checkoutToken,
          booking_type: 'property',
          payment_type: 'booking',
          client: 'mobile',
          return_to_app: true,
          app_scheme: 'akwahomemobile',
          amount: cardChargeAmount,
          property_title: property.title,
          check_in: formatDateForAPI(checkIn!),
          check_out: formatDateForAPI(checkOut!),
          customer_country: ((user?.user_metadata as any)?.country_code || (user?.user_metadata as any)?.country || ''),
          propertyId: property.id,
          checkInDate: formatDateForAPI(checkIn!),
          checkOutDate: formatDateForAPI(checkOut!),
          guestsCount: totalGuests,
          adultsCount: adults,
          childrenCount: children,
          infantsCount: infants,
          totalPrice: pricing.finalTotal,
          discountAmount: totalDiscountAmount,
          discountApplied,
          originalTotal,
          messageToHost: message.trim() || undefined,
          voucherCode: voucherDiscount?.valid ? voucherCode.trim() : undefined,
          paymentMethod: 'card',
          paymentPlan: effectivePaymentPlan,
          paymentCurrency: currency,
          paymentRate: currency === 'EUR' ? rates.EUR : undefined,
          hostNetAmount,
          hostCommission: hostCommissionAmount,
          pricingSnapshot: {
            basePrice: pricing.pricing.originalTotal || pricing.pricing.totalPrice || 0,
            priceAfterDiscount: pricing.pricing.totalPrice || 0,
            totalCleaningFee: pricing.fees.cleaningFee || 0,
            totalTaxes: pricing.fees.taxes || 0,
            serviceFee: pricing.fees.serviceFee || 0,
            hostCommission: hostCommissionAmount,
            hostNetAmount,
            finalTotal: pricing.finalTotal,
          },
        };
        if (currency === 'EUR' && rates.EUR) {
          body.currency = 'eur';
          body.rate = rates.EUR;
        }
        // Sinon paiement en XOF (CFA) : pas de currency/rate, le backend charge en XOF
        const checkoutResult = await createCheckoutSession(body);

        setPendingStripeCheckoutToken(checkoutResult.checkout_token ?? checkoutToken);
        setPendingStripeStartedAt(Date.now());
        setStripeTimeLeftSec(Math.floor(STRIPE_PENDING_TIMEOUT_MS / 1000));
        setOpeningStripe(false);
        Linking.openURL(checkoutResult.url).catch((openErr) => {
          console.error('Linking.openURL failed:', openErr);
          Alert.alert(
            t('booking.payment'),
            t('booking.paymentOpenFailed'),
            [{ text: t('common.ok') }]
          );
        });
        return;
      } catch (stripeErr) {
        console.error('Stripe checkout error:', stripeErr);
        setOpeningStripe(false);
        const msg = stripeErr instanceof Error ? stripeErr.message : t('booking.paymentInitFailed');
        Alert.alert(t('booking.payment'), msg, [{ text: t('common.ok') }]);
        return;
      }
    }

    async function runWaveCheckout() {
      try {
        setOpeningStripe(true);
        const checkoutToken = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
        if (!(await reservePromoIfAny(checkoutToken))) {
          setOpeningStripe(false);
          return;
        }
        // Montants métier toujours en XOF (Wave n’accepte que le FCFA).
        const waveAmountXof = Math.round(cardChargeAmount);
        const waveBody: Record<string, unknown> = {
          ...promoPayload,
          checkout_token: checkoutToken,
          payment_type: 'booking',
          booking_type: 'property',
          client: 'mobile',
          return_to_app: true,
          app_scheme: 'akwahomemobile',
          amount: waveAmountXof,
          property_title: property.title,
          check_in: formatDateForAPI(checkIn!),
          check_out: formatDateForAPI(checkOut!),
          customer_country: ((user?.user_metadata as any)?.country_code || (user?.user_metadata as any)?.country || ''),
          propertyId: property.id,
          checkInDate: formatDateForAPI(checkIn!),
          checkOutDate: formatDateForAPI(checkOut!),
          guestsCount: totalGuests,
          adultsCount: adults,
          childrenCount: children,
          infantsCount: infants,
          totalPrice: pricing.finalTotal,
          discountAmount: totalDiscountAmount,
          discountApplied,
          originalTotal,
          messageToHost: message.trim() || undefined,
          voucherCode: voucherDiscount?.valid ? voucherCode.trim() : undefined,
          paymentMethod: 'wave',
          paymentPlan: effectivePaymentPlan,
          paymentCurrency: currency,
          paymentRate: currency === 'EUR' ? rates.EUR : undefined,
          hostNetAmount,
          hostCommission: hostCommissionAmount,
          pricingSnapshot: {
            basePrice: pricing.pricing.originalTotal || pricing.pricing.totalPrice || 0,
            priceAfterDiscount: pricing.pricing.totalPrice || 0,
            totalCleaningFee: pricing.fees.cleaningFee || 0,
            totalTaxes: pricing.fees.taxes || 0,
            serviceFee: pricing.fees.serviceFee || 0,
            hostCommission: hostCommissionAmount,
            hostNetAmount,
            finalTotal: pricing.finalTotal,
          },
        };
        const waveResult = await createWaveCheckoutSession(waveBody);
        setPendingWaveCheckoutToken(waveResult.checkout_token ?? checkoutToken);
        setPendingStripeStartedAt(Date.now());
        setStripeTimeLeftSec(Math.floor(STRIPE_PENDING_TIMEOUT_MS / 1000));
        setOpeningStripe(false);
        await openWavePayment(waveResult.wave_launch_url);
        return;
      } catch (waveErr) {
        console.error('Wave checkout error:', waveErr);
        setOpeningStripe(false);
        const msg = waveErr instanceof Error ? waveErr.message : t('booking.waveInitFailed');
        Alert.alert(t('booking.paymentWave'), msg, [{ text: t('common.ok') }]);
        return;
      }
    }

    // Autres moyens de paiement : créer la réservation puis emails (useBookings)
    if (!(await reservePromoIfAny(null))) {
      return;
    }
    const result = await createBooking({
      propertyId: property.id,
      checkInDate: formatDateForAPI(checkIn),
      checkOutDate: formatDateForAPI(checkOut),
      guestsCount: totalGuests,
      adultsCount: adults,
      childrenCount: children,
      infantsCount: infants,
      totalPrice: pricing.finalTotal,
      discountAmount: totalDiscountAmount,
      discountApplied,
      originalTotal,
      nightsTotal: Math.round((effectivePrice ?? (property.price_per_night || 0)) * pricing.nights),
      messageToHost: message.trim() || undefined,
      voucherCode: voucherDiscount?.valid ? voucherCode.trim() : undefined,
      paymentMethod: selectedPaymentMethod,
      paymentPlan: effectivePaymentPlan,
      paymentCurrency: currency,
      paymentRate: currency === 'EUR' ? rates.EUR : undefined,
    });

    if (!result.success && 'error' in result) {
      if (result.error === 'IDENTITY_REQUIRED') {
        Alert.alert(
          t('booking.identityRequired'),
          t('booking.identityRequiredDesc'),
          [{ text: t('common.ok') }]
        );
        return;
      }
      if (result.error === 'IDENTITY_NOT_VERIFIED') {
        Alert.alert(
          t('booking.identityPendingTitle'),
          t('booking.identityPendingDesc'),
          [{ text: t('common.ok') }]
        );
        return;
      }
    }

    if (result.success) {
      const isAutoBooking = property.auto_booking === true;
      Alert.alert(
        isAutoBooking ? t('booking.success') : t('booking.requestSent'),
        isAutoBooking
          ? t('booking.successAutoDesc')
          : t('booking.requestSentDesc'),
        [{
          text: t('common.ok'),
          onPress: () => {
            setCheckIn(null);
            setCheckOut(null);
            setAdults(1);
            setChildren(0);
            setInfants(0);
            setMessage('');
            setVoucherCode('');
            setVoucherDiscount(null);
            onClose();
          },
        }]
      );
    } else {
      console.error('Erreur de réservation:', result.error || 'Erreur inconnue');
      Alert.alert(
        t('common.error'), 
        result.error || t('booking.submitError')
      );
    }
  };

  const formatPrice = (price: number, showOriginal?: boolean) =>
    formatPriceCurrency(price, showOriginal ?? false);
  /** « … » tant que le prix des dates choisies n'est pas connu : jamais de total au prix de base. */
  const formatPayment = (price: number) =>
    checkIn && checkOut && effectivePrice === null ? '…' : formatPriceForPayment(price);

  const [lastPaymentStatus, setLastPaymentStatus] = useState<{ payment_status: string; booking_status: string } | null>(null);

  const checkStripePaymentCompleted = useCallback(async (opts: { bookingId?: string; checkoutToken?: string; wave?: boolean }): Promise<{ paid: boolean; payment_status?: string; booking_status?: string; error?: string }> => {
    const { bookingId, checkoutToken, wave } = opts;
    const fallback = { paid: false, payment_status: 'pending', booking_status: 'pending' };
    if (!bookingId && !checkoutToken) return fallback;
    try {
      const result = await checkPaymentStatus({
        booking_type: 'property',
        payment_type: 'booking',
        ...(checkoutToken ? { checkout_token: checkoutToken } : {}),
        ...(bookingId ? { booking_id: bookingId } : {}),
        ...(wave ? { wave: true } : {}),
      });
      setLastPaymentStatus({ payment_status: result.payment_status ?? 'pending', booking_status: result.booking_status ?? 'pending' });
      if (result.error) return { paid: false, payment_status: result.payment_status, booking_status: result.booking_status, error: result.error };
      if (result.is_confirmed) return { paid: true, payment_status: result.payment_status, booking_status: result.booking_status };

      if (bookingId) {
        const { data: paymentData } = await supabase
          .from('payments')
          .select('status')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: false })
          .limit(1);
        const directPaymentStatus = String(paymentData?.[0]?.status || '').toLowerCase();
        if (['completed', 'succeeded', 'paid'].includes(directPaymentStatus)) {
          setLastPaymentStatus({ payment_status: directPaymentStatus, booking_status: result.booking_status ?? 'pending' });
          return { paid: true, payment_status: directPaymentStatus, booking_status: result.booking_status };
        }
        const { data: bookingData } = await supabase
          .from('bookings')
          .select('status')
          .eq('id', bookingId)
          .maybeSingle();
        const directBookingStatus = String(bookingData?.status || '').toLowerCase();
        if (['confirmed', 'completed'].includes(directBookingStatus)) {
          setLastPaymentStatus({ payment_status: result.payment_status ?? 'pending', booking_status: directBookingStatus });
          return { paid: true, payment_status: result.payment_status, booking_status: directBookingStatus };
        }
      }
      return { paid: false, payment_status: result.payment_status, booking_status: result.booking_status };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Erreur vérification Stripe:', err);
      return { paid: false, error: msg, ...fallback };
    }
  }, []);

  const cancelPendingCardBooking = useCallback(async (bookingId: string, reason: string) => {
    try {
      const { data: paymentData } = await supabase
        .from('payments')
        .select('status')
        .eq('booking_id', bookingId)
        .order('created_at', { ascending: false })
        .limit(1);

      const paymentStatus = String(paymentData?.[0]?.status || '').toLowerCase();
      const isPaid = ['completed', 'succeeded', 'paid'].includes(paymentStatus);
      if (isPaid) return false;

      const { error } = await supabase
        .from('bookings')
        .update({
          status: 'cancelled',
          cancellation_reason: reason,
          cancelled_by: user?.id || null,
          cancelled_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', bookingId)
        .eq('guest_id', user?.id || '');

      if (error) {
        console.error('Erreur annulation réservation carte pending:', error);
        return false;
      }

      return true;
    } catch (err) {
      console.error('Erreur inattendue annulation pending card:', err);
      return false;
    }
  }, [user?.id]);

  const resetStripePendingState = useCallback(() => {
    setPendingStripeBookingId(null);
    setPendingStripeCheckoutToken(null);
    setPendingWaveCheckoutToken(null);
    setPendingStripeStartedAt(null);
    setStripeTimeLeftSec(0);
    setCheckingStripeStatus(false);
    setOpeningStripe(false);
    setLastPaymentStatus(null);
  }, []);

  const isPendingStripe = !!pendingStripeCheckoutToken || !!pendingStripeBookingId || !!pendingWaveCheckoutToken;

  const handleAbandonStripeOperation = useCallback(async () => {
    if (!isPendingStripe) {
      onClose();
      return;
    }
    if (pendingWaveCheckoutToken) {
      Alert.alert(
        t('booking.abandonPayment'),
        t('booking.abandonPaymentDesc'),
        [
          { text: t('booking.continuePayment'), style: 'cancel' },
          { text: t('booking.abandonConfirm'), style: 'destructive', onPress: () => { resetStripePendingState(); onClose(); } },
        ]
      );
      return;
    }
    if (pendingStripeCheckoutToken) {
      Alert.alert(
        t('booking.abandonPayment'),
        t('booking.abandonPaymentDesc'),
        [
          { text: t('booking.continuePayment'), style: 'cancel' },
          { text: t('booking.abandonConfirm'), style: 'destructive', onPress: () => { resetStripePendingState(); onClose(); } },
        ]
      );
      return;
    }
    Alert.alert(
      t('booking.abandonPayment'),
      t('booking.abandonPaymentDescWithBooking'),
      [
        { text: t('booking.continuePayment'), style: 'cancel' },
        {
          text: t('booking.abandonConfirm'),
          style: 'destructive',
          onPress: async () => {
            await cancelPendingCardBooking(pendingStripeBookingId, 'Paiement carte abandonné');
            resetStripePendingState();
            onClose();
          },
        },
      ]
    );
  }, [isPendingStripe, pendingStripeCheckoutToken, pendingWaveCheckoutToken, pendingStripeBookingId, cancelPendingCardBooking, resetStripePendingState, onClose, t]);

  const verifyStripePaymentNow = useCallback(async () => {
    const hasPending = pendingStripeCheckoutToken || pendingStripeBookingId || pendingWaveCheckoutToken;
    if (!hasPending || checkingStripeStatus) return;
    setCheckingStripeStatus(true);
    const opts = pendingWaveCheckoutToken
      ? { checkoutToken: pendingWaveCheckoutToken, wave: true }
      : pendingStripeCheckoutToken
        ? { checkoutToken: pendingStripeCheckoutToken }
        : { bookingId: pendingStripeBookingId! };
    const isRetryableError = (err: string) =>
      /failed to send|edge function|network|timeout|connexion|erreur de connexion/i.test(err || '');
    let result = await checkStripePaymentCompleted(opts);
    for (let attempt = 1; attempt <= 2 && !result.paid && result.error && isRetryableError(result.error); attempt++) {
      await new Promise((r) => setTimeout(r, 1500));
      result = await checkStripePaymentCompleted(opts);
    }
    setCheckingStripeStatus(false);

    // Paiement reçu mais mis en vérification par l'équipe : arrêter l'attente et prévenir.
    if (result.payment_status === 'review') {
      resetStripePendingState();
      setLastPaymentStatus(null);
      Alert.alert('Paiement en cours de vérification', result.error || PAYMENT_REVIEW_MESSAGE);
      return;
    }

    if (result.paid) {
      setCardPaymentSuccessSubtitle(
        property.auto_booking
          ? t('booking.successAutoShort')
          : t('booking.requestSentShort')
      );
      setShowCardPaymentSuccess(true);
      resetStripePendingState();
      setLastPaymentStatus(null);
      setCheckIn(null);
      setCheckOut(null);
      setAdults(1);
      setChildren(0);
      setInfants(0);
      setMessage('');
      setVoucherCode('');
      setVoucherDiscount(null);
    }
    // Si result.error : ne rien afficher, laisser le polling continuer jusqu'à ce que le paiement soit confirmé
  }, [
    pendingStripeCheckoutToken,
    pendingWaveCheckoutToken,
    pendingStripeBookingId,
    checkingStripeStatus,
    checkStripePaymentCompleted,
    property.auto_booking,
    resetStripePendingState,
    onClose,
    t,
  ]);

  useEffect(() => {
    const hasPending = pendingStripeCheckoutToken || pendingStripeBookingId || pendingWaveCheckoutToken;
    if (!hasPending || !pendingStripeStartedAt) return;

    const timer = setInterval(() => {
      const elapsed = Date.now() - pendingStripeStartedAt;
      const remainingMs = Math.max(0, STRIPE_PENDING_TIMEOUT_MS - elapsed);
      setStripeTimeLeftSec(Math.floor(remainingMs / 1000));

      if (remainingMs <= 0) {
        clearInterval(timer);
        (async () => {
          if (pendingStripeBookingId) {
            await cancelPendingCardBooking(pendingStripeBookingId, 'Paiement carte expiré (timeout)');
          }
          resetStripePendingState();
          Alert.alert(
            t('booking.paymentExpired'),
            pendingStripeCheckoutToken
              ? t('booking.paymentExpiredNoBooking')
              : t('booking.paymentExpiredCancelled')
          );
        })();
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [pendingStripeCheckoutToken, pendingWaveCheckoutToken, pendingStripeBookingId, pendingStripeStartedAt, cancelPendingCardBooking, resetStripePendingState]);

  useEffect(() => {
    const hasPending = pendingStripeCheckoutToken || pendingStripeBookingId || pendingWaveCheckoutToken;
    if (!hasPending) return;
    const poller = setInterval(() => verifyStripePaymentNow(), 2000);
    return () => clearInterval(poller);
  }, [pendingStripeCheckoutToken, pendingWaveCheckoutToken, pendingStripeBookingId, verifyStripePaymentNow]);

  useEffect(() => {
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasBackground = appStateRef.current === 'background' || appStateRef.current === 'inactive';
      const hasPending = pendingStripeCheckoutToken || pendingStripeBookingId || pendingWaveCheckoutToken;
      if (wasBackground && nextState === 'active' && hasPending) {
        // Délai pour laisser le StripeReturnHandler stocker le token d'annulation (évite le gel)
        setTimeout(async () => {
          const stored = await AsyncStorage.getItem('stripe_cancel_token');
          if (stored) {
            try {
              const { token, bookingId } = JSON.parse(stored);
              const matchesCancel = (token && token === pendingStripeCheckoutToken) || (bookingId && bookingId === pendingStripeBookingId);
              if (matchesCancel) {
                await AsyncStorage.removeItem('stripe_cancel_token');
                resetStripePendingState();
                return;
              }
            } catch {
              /* ignore */
            }
          }
          verifyStripePaymentNow();
          retryTimeout = setTimeout(() => verifyStripePaymentNow(), 2000);
        }, 200);
      }
      appStateRef.current = nextState;
    });
    return () => {
      if (retryTimeout) clearTimeout(retryTimeout);
      subscription.remove();
    };
  }, [pendingStripeCheckoutToken, pendingWaveCheckoutToken, pendingStripeBookingId, verifyStripePaymentNow, resetStripePendingState]);

  useEffect(() => {
    if (!visible) {
      if (pendingStripeBookingId) {
        cancelPendingCardBooking(pendingStripeBookingId, 'Paiement carte abandonné (modal fermé)');
      }
      resetStripePendingState();
    }
  }, [visible, pendingStripeBookingId, cancelPendingCardBooking, resetStripePendingState]);

  const validatePaymentInfo = () => {
    if (!selectedPaymentMethod) {
      Alert.alert(t('booking.paymentMethodRequired'), t('booking.paymentMethodRequiredDesc'));
      return false;
    }
    // Carte, Wave, cash : pas de saisie dans l'app (carte/Wave → checkout, cash → résa directe).
    if (selectedPaymentMethod === 'card' || selectedPaymentMethod === 'cash' || selectedPaymentMethod === 'wave') {
      return true;
    }
    Alert.alert(t('booking.comingSoon'), t('booking.comingSoonDesc'));
    return false;
  };

  const { nights, pricing, fees, finalTotal, amountBeforeCodes } = calculateTotal();
  const priceReady = effectivePrice !== null;
  const waitingForPrice = !!checkIn && !!checkOut && !priceReady && !priceFailed;
  const bookDisabled =
    waitingForPrice ||
    (!priceFailed && (loading || openingStripe || isPendingStripe || identityLoading || !hasUploadedIdentity || (!isVerified && verificationStatus !== 'pending')));
  const headerPrice = checkIn && checkOut ? effectivePrice : todayPrice;

  // La remise d'un code de campagne dépend du montant : on la redemande au serveur quand les
  // dates ou les voyageurs changent (et on retente un code refusé faute de dates).
  useEffect(() => {
    if (!visible || !voucherCode.trim()) return;
    if (voucherDiscount?.valid && !voucherDiscount.isPromo) return;
    const timeoutId = setTimeout(() => validateVoucherCode(voucherCode), 400);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amountBeforeCodes, nights]);
  // Paiement partiel : 100 % des frais de service au premier paiement, le reste (nuitées + ménage + taxes) en 50/50.
  const serviceFee = fees.serviceFee ?? 0;
  // Aligné web (propertyDraftCheckout) : le montant suit le choix utilisateur, pas allow_partial_payment.
  const effectivePaymentPlan = paymentPlan === 'split' ? 'split' : 'full';
  // Montants pré-calculés pour l'aperçu (option "split") et le calcul du montant réellement dû.
  const splitCardChargeAmount = Math.round((finalTotal - serviceFee) * 0.5) + serviceFee;
  const fullCardChargeAmount = finalTotal;
  const cardChargeAmount = effectivePaymentPlan === 'split'
    ? splitCardChargeAmount
    : fullCardChargeAmount;
  const canPayByCard = true; // Carte acceptée en CFA (XOF) et en EUR
  /** Cagnotte : Wave en FCFA, au moins 2 parts de 5 000 FCFA, interrupteur group_payment. */
  const canPayTogether =
    !!featureFlags.group_payment && currency === 'XOF' && nights > 0 && finalTotal >= 2 * GROUP_MIN_SHARE;

  /** Total de la cagnotte : logement + voiture du Plan s'il y en a une. */
  const groupTotal = finalTotal + (planVehicle ? planVehicle.quote.totalPrice : 0);
  /** Le Plan (voiture avec chauffeur) : proposé à tous, payé seul ou à plusieurs, en FCFA. */
  const canOfferPlan = !!featureFlags.group_payment && currency === 'XOF' && nights > 0 && !!user?.id;
  const planCheckIn = checkIn && nights > 0 ? formatDateForAPI(checkIn) : '';
  const planCheckOut = checkOut && nights > 0 ? formatDateForAPI(checkOut) : '';

  // Si le total change (dates, voyageurs, voiture), on repart sur des parts égales.
  useEffect(() => {
    if (!payTogether) return;
    if (!canPayTogether) {
      setPayTogether(false);
      setSelectedPaymentMethod(null);
      return;
    }
    setGroupShares((prev) =>
      Math.round(prev.reduce((a, x) => a + x.amount, 0)) === Math.round(groupTotal)
        ? prev
        : equalShares(groupTotal, prev.length || 2, prev),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupTotal, payTogether, canPayTogether]);

  // Le Plan : voitures avec chauffeur disponibles pour ces dates.
  useEffect(() => {
    setPlanVehicle(null);
    // Plus de proposition de voitures dans la fenêtre de paiement (elles sont sur la fiche) :
    // seule la voiture déjà choisie (fiche, Monte ton Plan, voyage) est chargée.
    if (!visible || !canOfferPlan || !user?.id || !planCheckIn || !planCheckOut || !initialPlanVehicleId) {
      setPlanOptions(null);
      return;
    }
    let cancelled = false;
    setPlanLoading(true);
    findPlanVehicles({
      propertyId: property.id,
      checkIn: planCheckIn,
      checkOut: planCheckOut,
      userId: user.id,
      quote: quoteVehicle as never,
      includeVehicleId: initialPlanVehicleId,
    })
      .then((list) => {
        if (cancelled) return;
        setPlanOptions(list);
        const pre = initialPlanVehicleId ? list.find((v) => v.id === initialPlanVehicleId) : null;
        if (pre) setPlanVehicle(pre);
      })
      .catch(() => !cancelled && setPlanOptions([]))
      .finally(() => !cancelled && setPlanLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, canOfferPlan, user?.id, property.id, planCheckIn, planCheckOut, initialPlanVehicleId]);

  // Le Plan payé seul : en entier, par Wave ou carte (pas d'espèces ni de paiement en deux fois).
  useEffect(() => {
    if (!planVehicle || payTogether) return;
    if (paymentPlan !== 'full') setPaymentPlan('full');
    if (selectedPaymentMethod === 'cash') setSelectedPaymentMethod(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planVehicle, payTogether, paymentPlan, selectedPaymentMethod]);

  // « Monte ton Plan » → « On partage à N » : cagnotte déjà réglée à l'ouverture, une fois la voiture chargée.
  const groupPresetApplied = useRef(false);
  useEffect(() => {
    if (!visible) {
      groupPresetApplied.current = false;
      return;
    }
    if (groupPresetApplied.current || !initialGroupShares || initialGroupShares < 2 || planLoading) return;
    if (initialPlanVehicleId && !planVehicle && planOptions === null) return;
    if (!canPayTogether || groupTotal <= 0) return;
    groupPresetApplied.current = true;
    setPayTogether(true);
    setPaymentPlan('full');
    setSelectedPaymentMethod('wave');
    const members = trip?.members.slice(0, 10) ?? [];
    setGroupShares(
      equalShares(
        groupTotal,
        Math.min(initialGroupShares, 10),
        members.map((m, i) => ({ label: i === 0 ? 'Moi' : m.first_name, amount: 0, member_id: i === 0 ? undefined : m.user_id })),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialGroupShares, planLoading, planVehicle, planOptions, canPayTogether, groupTotal]);

  // Fermeture de la fenêtre : on repart sans cagnotte.
  useEffect(() => {
    if (!visible) {
      setPayTogether(false);
      setPlanVehicle(null);
    }
  }, [visible]);

  if (showCardPaymentSuccess) {
    return (
      <Modal visible={visible} transparent animationType="fade">
        <View style={styles.overlay}>
          <CardPaymentSuccessView subtitle={cardPaymentSuccessSubtitle} />
          <TouchableOpacity
            style={styles.cardSuccessOkButton}
            onPress={() => {
              setShowCardPaymentSuccess(false);
              setCardPaymentSuccessSubtitle('');
              onClose();
            }}
          >
            <Text style={styles.cardSuccessOkButtonText}>OK</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={isPendingStripe ? handleAbandonStripeOperation : onClose}
    >
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={isPendingStripe ? handleAbandonStripeOperation : onClose} style={styles.closeButton}>
            <Ionicons name="close" size={24} color="#333" />
          </TouchableOpacity>
          <Text style={styles.title}>{t('booking.title')}</Text>
          <View style={styles.placeholder} />
        </View>

        <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
          {/* Informations de la propriété */}
          <View style={styles.propertyInfo}>
            <TouchableOpacity onPress={onClose} activeOpacity={0.7}>
              <Text style={[styles.propertyTitle, styles.propertyTitleLink]}>{property.title}</Text>
            </TouchableOpacity>
            <Text style={styles.propertyLocation}>
              📍 {typeof property.location === 'object' && property.location !== null && 'name' in property.location
                ? (property.location as any).name 
                : typeof property.location === 'string' 
                ? property.location 
                : (property as any).locations?.name || t('bookings.locationUnknown')}
            </Text>
            <Text style={styles.propertyPrice}>
              {headerPrice !== null ? formatPrice(headerPrice) : '…'}/{t('common.perNight')}
            </Text>
          </View>

          {/* Vérification d'identité - Afficher seulement si pas de document OU document rejeté */}
          {!hasUploadedIdentity || (!isVerified && verificationStatus === 'rejected') ? (
            <View style={styles.identitySection}>
              <BookingIdentityAlert />
            </View>
          ) : null}

          {/* Sélection des dates */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('booking.stayDates')}</Text>
            <TouchableOpacity 
              style={styles.dateSelector}
              onPress={() => setShowCalendar(true)}
            >
              <View style={styles.dateItem}>
                <Text style={styles.dateLabel}>{t('booking.arrival')}</Text>
                <Text style={styles.dateValue}>
                  {checkIn ? formatDateDisplay(checkIn) : t('booking.selectDates')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#666" />
              <View style={styles.dateItem}>
                <Text style={styles.dateLabel}>{t('booking.departure')}</Text>
                <Text style={styles.dateValue}>
                  {checkOut ? formatDateDisplay(checkOut) : t('booking.selectDates')}
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          {/* Nombre de voyageurs */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('booking.guests')}</Text>
            
            <View style={styles.guestRow}>
              <Text style={styles.guestLabel}>{t('booking.adults')}</Text>
              <View style={styles.guestControls}>
                <TouchableOpacity
                  style={styles.guestButton}
                  onPress={() => setAdults(Math.max(1, adults - 1))}
                >
                  <Ionicons name="remove" size={20} color="#2E7D32" />
                </TouchableOpacity>
                <Text style={styles.guestCount}>{adults}</Text>
                <TouchableOpacity
                  style={styles.guestButton}
                  onPress={() => setAdults(adults + 1)}
                >
                  <Ionicons name="add" size={20} color="#2E7D32" />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.guestRow}>
              <Text style={styles.guestLabel}>{t('booking.children')}</Text>
              <View style={styles.guestControls}>
                <TouchableOpacity
                  style={styles.guestButton}
                  onPress={() => setChildren(Math.max(0, children - 1))}
                >
                  <Ionicons name="remove" size={20} color="#2E7D32" />
                </TouchableOpacity>
                <Text style={styles.guestCount}>{children}</Text>
                <TouchableOpacity
                  style={styles.guestButton}
                  onPress={() => setChildren(children + 1)}
                >
                  <Ionicons name="add" size={20} color="#2E7D32" />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.guestRow}>
              <Text style={styles.guestLabel}>{t('booking.infants')}</Text>
              <View style={styles.guestControls}>
                <TouchableOpacity
                  style={styles.guestButton}
                  onPress={() => setInfants(Math.max(0, infants - 1))}
                >
                  <Ionicons name="remove" size={20} color="#2E7D32" />
                </TouchableOpacity>
                <Text style={styles.guestCount}>{infants}</Text>
                <TouchableOpacity
                  style={styles.guestButton}
                  onPress={() => setInfants(infants + 1)}
                >
                  <Ionicons name="add" size={20} color="#2E7D32" />
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Code promotionnel */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('booking.voucherCode')}</Text>
            <View style={styles.voucherContainer}>
              <TextInput
                style={[
                  styles.voucherInput,
                  voucherDiscount?.valid && styles.voucherInputValid,
                  voucherDiscount?.valid === false && styles.voucherInputError
                ]}
                placeholder={t('booking.voucherPlaceholder')}
                value={voucherCode}
                onChangeText={(text) => setVoucherCode(text.toUpperCase())}
                autoCapitalize="characters"
                placeholderTextColor="#999"
              />
              {validatingVoucher && (
                <ActivityIndicator size="small" color="#e67e22" style={styles.voucherLoader} />
              )}
              {voucherDiscount?.valid && !validatingVoucher && (
                <Ionicons name="checkmark-circle" size={20} color="#2E7D32" style={styles.voucherIcon} />
              )}
              {voucherDiscount?.valid === false && !validatingVoucher && (
                <Ionicons name="close-circle" size={20} color="#e74c3c" style={styles.voucherIcon} />
              )}
            </View>
            {voucherDiscount?.error && (
              <Text style={styles.voucherError}>{voucherDiscount.error}</Text>
            )}
            {voucherDiscount?.valid && voucherDiscount.discountPercentage && (
              <Text style={styles.voucherSuccess}>
                {t('booking.voucherValid')} {voucherDiscount.discountPercentage}% {t('booking.voucherApplied')}
              </Text>
            )}
            {voucherDiscount?.valid && voucherDiscount.discountAmount && (
              <Text style={styles.voucherSuccess}>
                {t('booking.voucherValid')} {formatPrice(voucherDiscount.discountAmount)} {t('booking.voucherApplied')}
              </Text>
            )}
          </View>

          {/* Message à l'hôte */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('booking.messageToHost')}</Text>
            <TextInput
              style={styles.messageInput}
              placeholder={t('booking.messagePlaceholder')}
              value={message}
              onChangeText={setMessage}
              multiline
              numberOfLines={3}
            />
          </View>

          {/* Plan de paiement - Affiché uniquement si le bien autorise le paiement partiel (pas si null/non renseigné) */}
          {checkIn && checkOut && nights > 0 && property.allow_partial_payment === true && !payTogether && !planVehicle && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('booking.paymentPlan')}</Text>
              <View style={styles.paymentPlanContainer}>
                <TouchableOpacity
                  style={[
                    styles.paymentPlanOption,
                    paymentPlan === 'full' && styles.paymentPlanSelected
                  ]}
                  onPress={() => {
                    setPaymentPlan('full');
                    // Si espèces est sélectionné et on passe à full, on peut garder espèces
                  }}
                >
                  <View style={styles.paymentPlanContent}>
                    <Ionicons 
                      name="card" 
                      size={24} 
                      color={paymentPlan === 'full' ? '#2E7D32' : '#666'} 
                    />
                    <View style={styles.paymentPlanInfo}>
                      <Text style={[
                        styles.paymentPlanTitle,
                        paymentPlan === 'full' && styles.paymentPlanTitleSelected
                      ]}>
                        {t('booking.payFull')}
                      </Text>
                      <Text style={styles.paymentPlanDescription}>
                        {t('booking.payFullDesc')}
                      </Text>
                      <Text style={styles.paymentPlanAmount}>
                        {formatPayment(finalTotal)} {t('common.now')}
                      </Text>
                    </View>
                    {paymentPlan === 'full' && (
                      <Ionicons name="checkmark-circle" size={20} color="#2E7D32" />
                    )}
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.paymentPlanOption,
                    paymentPlan === 'split' && styles.paymentPlanSelected,
                    selectedPaymentMethod === 'cash' && styles.paymentPlanDisabled
                  ]}
                  onPress={() => {
                    if (selectedPaymentMethod === 'cash') {
                      Alert.alert(
                        t('common.error'),
                        t('booking.splitNotAvailableCash')
                      );
                      return;
                    }
                    setPaymentPlan('split');
                  }}
                  disabled={selectedPaymentMethod === 'cash'}
                >
                  <View style={styles.paymentPlanContent}>
                    <Ionicons 
                      name="calendar" 
                      size={24} 
                      color={paymentPlan === 'split' && selectedPaymentMethod !== 'cash' ? '#2E7D32' : '#666'} 
                    />
                    <View style={styles.paymentPlanInfo}>
                      <Text style={[
                        styles.paymentPlanTitle,
                        paymentPlan === 'split' && styles.paymentPlanTitleSelected
                      ]}>
                        {t('booking.paySplit')}
                      </Text>
                      <Text style={styles.paymentPlanDescription}>
                        {t('booking.paySplitDesc')}
                      </Text>
                      <Text style={styles.paymentPlanAmount}>
                        {/* Aperçu: montants si l'utilisateur choisit "split" */}
                        {formatPayment(splitCardChargeAmount)} {t('common.now')}, {formatPayment(finalTotal - splitCardChargeAmount)} {t('booking.onArrival')}
                      </Text>
                      <Text style={styles.paymentPlanNote}>
                        Le premier paiement inclut tous les frais AkwaHome. Le reste sera payable à l’arrivée.
                      </Text>
                    </View>
                    {paymentPlan === 'split' && selectedPaymentMethod !== 'cash' && (
                      <Ionicons name="checkmark-circle" size={20} color="#2E7D32" />
                    )}
                  </View>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {(pendingStripeBookingId || pendingStripeCheckoutToken || pendingWaveCheckoutToken) && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                {property.auto_booking ? t('booking.paymentPending') : t('booking.awaitingAcceptance')}
              </Text>
              <View style={styles.stripePendingBox}>
                <ActivityIndicator size="small" color={pendingWaveCheckoutToken ? '#8b5cf6' : '#2563eb'} />
                <Text style={styles.stripePendingText}>
                  {pendingWaveCheckoutToken
                    ? (property.auto_booking
                        ? t('booking.wavePendingAuto')
                        : t('booking.wavePendingRequest'))
                    : (property.auto_booking
                        ? t('booking.stripePendingAuto')
                        : t('booking.stripePendingRequest'))}
                </Text>
                {lastPaymentStatus && (
                  <Text style={styles.stripeStatusText}>
                    Statut : paiement {lastPaymentStatus.payment_status} · réservation {lastPaymentStatus.booking_status}
                  </Text>
                )}
                <Text style={styles.stripePendingCountdown}>
                  {t('booking.expiresIn', {
                    time: `${Math.max(0, Math.floor(stripeTimeLeftSec / 60))}:${String(Math.max(0, stripeTimeLeftSec % 60)).padStart(2, '0')}`,
                  })}
                </Text>
                <View style={styles.stripePendingActions}>
                  <TouchableOpacity
                    style={[styles.stripeActionButton, styles.stripeActionPrimary]}
                    onPress={verifyStripePaymentNow}
                    disabled={checkingStripeStatus}
                  >
                    {checkingStripeStatus ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.stripeActionPrimaryText}>{t('booking.verifyPayment')}</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.stripeActionButton, styles.stripeActionDanger]}
                    onPress={handleAbandonStripeOperation}
                  >
                    <Text style={styles.stripeActionDangerText}>{t('booking.cancelPayment')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* Le Plan : voiture avec chauffeur, payée seul ou à plusieurs */}
          {canOfferPlan && !isPendingStripe && !!initialPlanVehicleId && (
            <View style={styles.section}>
              <PlanVehiclePicker
                options={planOptions ? planOptions.filter((v) => v.id === initialPlanVehicleId) : planOptions}
                loading={planLoading}
                selectedId={planVehicle?.id ?? null}
                onSelect={setPlanVehicle}
                checkInLabel={checkIn ? checkIn.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : ''}
                checkOutLabel={checkOut ? checkOut.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : ''}
              />
            </View>
          )}

          {/* Payer à plusieurs (cagnotte) */}
          {canPayTogether && !isPendingStripe && (
            <View style={styles.section}>
              <TouchableOpacity
                style={[styles.paymentPlanOption, payTogether && styles.paymentPlanSelected]}
                onPress={() => {
                  if (payTogether) {
                    setPayTogether(false);
                    setSelectedPaymentMethod(null);
                    return;
                  }
                  setPayTogether(true);
                  setPaymentPlan('full');
                  setSelectedPaymentMethod('wave');
                  setGroupShares((prev) => (prev.length ? equalShares(groupTotal, prev.length, prev) : equalShares(groupTotal, 2)));
                }}
              >
                <View style={styles.paymentPlanContent}>
                  <Ionicons name="people-outline" size={24} color={payTogether ? '#2E7D32' : '#666'} />
                  <View style={styles.paymentPlanInfo}>
                    <Text style={[styles.paymentPlanTitle, payTogether && styles.paymentPlanTitleSelected]}>
                      Payer à plusieurs
                    </Text>
                    <Text style={styles.paymentPlanDescription}>Chacun paie sa part par Wave ou carte bancaire</Text>
                  </View>
                  <Ionicons
                    name={payTogether ? 'checkmark-circle' : 'ellipse-outline'}
                    size={20}
                    color={payTogether ? '#2E7D32' : '#bbb'}
                  />
                </View>
              </TouchableOpacity>
              {payTogether && (
                <GroupSharesEditor
                  total={groupTotal}
                  shares={groupShares}
                  onChange={setGroupShares}
                  method={groupMethod}
                  onMethodChange={setGroupMethod}
                />
              )}
            </View>
          )}

          {/* Méthode de paiement - Affiché avant le résumé */}
          {checkIn && checkOut && nights > 0 && !payTogether && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('booking.paymentMethod')}</Text>
              <Text style={styles.paymentMethodHint}>{t('booking.clickToChoosePayment')}</Text>
              
              {/* Bouton pour ouvrir la pop-up de sélection */}
              <TouchableOpacity
                style={styles.paymentMethodSelector}
                onPress={() => setShowPaymentMethodModal(true)}
              >
                <View style={styles.paymentMethodSelectorContent}>
                  {!selectedPaymentMethod && (
                    <>
                      <Ionicons name="wallet-outline" size={24} color="#666" />
                      <Text style={[styles.paymentMethodSelectorText, { color: '#666' }]}>{t('booking.choosePaymentMethod')}</Text>
                    </>
                  )}
                  {selectedPaymentMethod === 'card' && (
                    <>
                      <Ionicons name="card" size={24} color="#2563eb" />
                      <Text style={styles.paymentMethodSelectorText}>{t('booking.card')}</Text>
                    </>
                  )}
                  {selectedPaymentMethod === 'wave' && (
                    <>
                      <Ionicons name="phone-portrait" size={24} color="#8b5cf6" />
                      <Text style={styles.paymentMethodSelectorText}>{t('booking.wave')}</Text>
                    </>
                  )}
                  {selectedPaymentMethod === 'cash' && (
                    <>
                      <Ionicons name="cash" size={24} color="#6b7280" />
                      <Text style={styles.paymentMethodSelectorText}>{t('booking.cash')}</Text>
                    </>
                  )}
                </View>
                <Ionicons name="chevron-forward" size={20} color="#666" />
              </TouchableOpacity>

              {/* Informations de paiement - Affiché juste en dessous de la méthode sélectionnée */}
              {selectedPaymentMethod === 'card' && (
                <View style={styles.paymentInfoContainer}>
                  <View style={styles.securityInfo}>
                    <Ionicons name="card" size={20} color="#2563eb" />
                    <Text style={styles.securityText}>
                      {property.auto_booking
                        ? t('booking.stripeRedirectAuto')
                        : t('booking.stripeRedirectRequest')}
                    </Text>
                  </View>
                </View>
              )}

              {selectedPaymentMethod === 'wave' && (
                <View style={styles.paymentInfoContainer}>
                  <View style={styles.securityInfo}>
                    <Ionicons name="phone-portrait" size={20} color="#8b5cf6" />
                    <Text style={styles.securityText}>
                      {property.auto_booking
                        ? t('booking.waveRedirectAuto')
                        : t('booking.waveRedirectRequest')}
                    </Text>
                  </View>
                </View>
              )}

              {/* Informations pour espèces - Affiché juste en dessous */}
              {selectedPaymentMethod === 'cash' && (
                <View style={styles.paymentInfoContainer}>
                  <Text style={styles.paymentInfoTitle}>{t('booking.paymentInfo')}</Text>
                  <View style={styles.paymentForm}>
                    <View style={styles.cashInfo}>
                      <Ionicons name="cash" size={48} color="#6b7280" />
                      <Text style={styles.cashTitle}>{t('booking.cashPayment')}</Text>
                      <Text style={styles.cashDescription}>
                        {t('booking.cashPaymentDesc')}
                      </Text>
                      <View style={styles.cashAmount}>
                        <Text style={styles.cashAmountLabel}>{t('booking.amountToPay')}</Text>
                        <Text style={styles.cashAmountValue}>{formatPayment(finalTotal)}</Text>
                      </View>
                    </View>
                  </View>
                </View>
              )}
            </View>
          )}

          {/* Résumé des prix */}
          {checkIn && checkOut && nights > 0 && priceReady && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('booking.priceSummary')}</Text>
                <View style={styles.priceBreakdown}>
                <View style={styles.priceRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.priceLabel}>
                      {formatPayment(effectivePrice ?? 0)}{' '}
                      {t(nights > 1 ? 'booking.nightsTimes_other' : 'booking.nightsTimes', { count: String(nights) })}
                    </Text>
                  </View>
                  <Text style={styles.priceValue}>{formatPayment(pricing.originalTotal)}</Text>
                </View>
                
                {pricing.discountApplied && (
                  <View style={styles.priceRow}>
                    <Text style={styles.discountLabel}>
                      {pricing.discountType === 'long_stay' 
                        ? t('booking.longStayDiscount', {
                            pct: String(property.long_stay_discount_percentage),
                            nights: String(property.long_stay_discount_min_nights),
                          })
                        : t('booking.stayDiscount', {
                            pct: String(property.discount_percentage),
                            nights: String(property.discount_min_nights),
                          })
                      }
                    </Text>
                    <Text style={styles.discountValue}>-{formatPayment(pricing.discountAmount)}</Text>
                  </View>
                )}
                
                {(fees.cleaningFee ?? 0) > 0 && (
                  <View style={styles.priceRow}>
                    <Text style={styles.priceLabel}>{t('booking.cleaningFee')}</Text>
                    <Text style={styles.priceValue}>{formatPayment(fees.cleaningFee ?? 0)}</Text>
                  </View>
                )}
                
                {(fees.serviceFee ?? 0) > 0 && (
                  <View style={styles.priceRow}>
                    <Text style={styles.priceLabel}>{t('booking.serviceFee')}</Text>
                    <Text style={styles.priceValue}>{formatPayment(fees.serviceFee ?? 0)}</Text>
                  </View>
                )}
                
                {(fees.taxes ?? 0) > 0 && (
                  <View style={styles.priceRow}>
                    <Text style={styles.priceLabel}>{t('booking.taxes')}</Text>
                    <Text style={styles.priceValue}>{formatPayment(fees.taxes ?? 0)}</Text>
                  </View>
                )}
                
                {voucherDiscount?.valid && (voucherDiscount.discountPercentage || voucherDiscount.discountAmount) && (
                  <View style={styles.priceRow}>
                    <Text style={styles.discountLabel}>
                      Réduction code promo
                    </Text>
                    <Text style={styles.discountValue}>-{formatPayment(
                      voucherDiscount.discountPercentage 
                        ? Math.round((pricing.totalPrice + fees.totalFees) * (voucherDiscount.discountPercentage / 100))
                        : (voucherDiscount.discountAmount || 0)
                    )}</Text>
                  </View>
                )}
                
                <View style={[styles.priceRow, styles.totalRow]}>
                  <Text style={styles.totalLabel}>
                    {(selectedPaymentMethod === 'card' || selectedPaymentMethod === 'wave') && effectivePaymentPlan === 'split'
                      ? t('booking.totalPayNow')
                      : selectedPaymentMethod === 'card'
                        ? t('booking.totalPayByCard')
                        : t('booking.total')}
                  </Text>
                  <Text style={styles.totalValue}>
                    {(selectedPaymentMethod === 'card' || selectedPaymentMethod === 'wave') && effectivePaymentPlan === 'split'
                      ? (currency === 'EUR' && rates.EUR
                          ? `~${(cardChargeAmount / rates.EUR).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € (${cardChargeAmount.toLocaleString('fr-FR')} FCFA)`
                          : formatPayment(cardChargeAmount))
                      : selectedPaymentMethod === 'card'
                        ? (currency === 'EUR' && rates.EUR
                            ? `~${(finalTotal / rates.EUR).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € (${finalTotal.toLocaleString('fr-FR')} FCFA)`
                            : formatPayment(finalTotal))
                      : (currency === 'EUR' && rates.EUR
                          ? `~${(finalTotal / rates.EUR).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € (${finalTotal.toLocaleString('fr-FR')} FCFA)`
                          : formatPayment(finalTotal))}
                  </Text>
                </View>
                {planVehicle && (
                  <>
                    <View style={styles.priceRow}>
                      <Text style={styles.priceLabel}>Voiture avec chauffeur · {planVehicle.title}</Text>
                      <Text style={styles.priceValue}>+{formatPayment(planVehicle.quote.totalPrice)}</Text>
                    </View>
                    <View style={[styles.priceRow, styles.totalRow]}>
                      <Text style={styles.totalLabel}>Total du Plan</Text>
                      <Text style={styles.totalValue}>{formatPayment(groupTotal)}</Text>
                    </View>
                  </>
                )}
                <Text style={styles.feesIncludedNote}>Frais et taxes comprises</Text>
                {(selectedPaymentMethod === 'card' || selectedPaymentMethod === 'wave') && effectivePaymentPlan === 'split' && (
                  <View style={styles.priceRow}>
                    <Text style={styles.priceLabel}>{t('booking.remainingOnArrival')}</Text>
                    <Text style={styles.priceValue}>{formatPayment(finalTotal - cardChargeAmount)}</Text>
                  </View>
                )}
              </View>
            </View>
          )}

        </ScrollView>

        {/* Bouton de réservation */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={[
              styles.bookButton, 
              bookDisabled && styles.bookButtonDisabled
            ]}
            onPress={priceFailed ? () => setPriceAttempt((n) => n + 1) : handleSubmit}
            disabled={bookDisabled}
          >
            {loading || openingStripe || checkingStripeStatus || identityLoading || waitingForPrice ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : priceFailed ? (
              <Text style={styles.bookButtonText}>
                {language === 'en' ? 'Price unavailable, try again' : 'Prix indisponible, réessayer'}
              </Text>
            ) : (
              <Text style={styles.bookButtonText}>
                {!hasUploadedIdentity
                  ? t('booking.identityRequired')
                  : hasUploadedIdentity && !isVerified && verificationStatus === 'rejected'
                    ? t('booking.identityRejected')
                    : openingStripe
                      ? (selectedPaymentMethod === 'wave' ? t('booking.openingWave') : t('booking.openingStripe'))
                    : isPendingStripe
                      ? (property.auto_booking ? t('booking.paymentPendingEllipsis') : t('booking.awaitingAcceptanceEllipsis'))
                    : payTogether
                      ? `Payer ma part · ${formatPayment(groupShares[0]?.amount ?? 0)}`
                    : planVehicle && (selectedPaymentMethod === 'wave' || selectedPaymentMethod === 'card')
                      ? `Payer le Plan · ${formatPayment(groupTotal)}`
                    : selectedPaymentMethod === 'card'
                      ? property.auto_booking
                        ? t('booking.payAndConfirm')
                        : t('booking.payAndSendRequest')
                    : selectedPaymentMethod === 'wave'
                      ? property.auto_booking
                        ? t('booking.payWithWave')
                        : t('booking.payWithWaveAndSend')
                    : selectedPaymentMethod === 'cash'
                      ? t('booking.confirmBooking')
                    : !selectedPaymentMethod
                      ? t('booking.choosePaymentMethod')
                    : effectivePaymentPlan === 'split'
                          ? `${t('booking.pay')} ${formatPayment(cardChargeAmount)} ${t('common.now')}`
                          : property.auto_booking 
                            ? t('booking.payAndBook')
                            : t('booking.sendRequest')
                }
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* Calendrier de disponibilité */}
      {showCalendar && (
        <Modal
          visible={showCalendar}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setShowCalendar(false)}
        >
          <AvailabilityCalendar
            propertyId={property.id}
            selectedCheckIn={checkIn}
            selectedCheckOut={checkOut}
            onDateSelect={(checkInDate, checkOutDate) => {
              // Normaliser les dates à minuit pour éviter les problèmes de fuseau horaire
              const normalizedCheckIn = checkInDate ? normalizeDate(checkInDate) : null;
              const normalizedCheckOut = checkOutDate ? normalizeDate(checkOutDate) : null;
              setCheckIn(normalizedCheckIn);
              setCheckOut(normalizedCheckOut);
              // La sauvegarde sera faite automatiquement par le useEffect
              // Redirection automatique vers la popup méthode de paiement après sélection des dates
              const hasBothDates = normalizedCheckIn && normalizedCheckOut && normalizedCheckOut > normalizedCheckIn;
              if (hasBothDates) {
                setTimeout(() => setShowPaymentMethodModal(true), 400);
              }
            }}
            onClose={() => setShowCalendar(false)}
          />
        </Modal>
      )}

      {/* Modal de sélection de méthode de paiement */}
      <Modal
        visible={showPaymentMethodModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowPaymentMethodModal(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setShowPaymentMethodModal(false)} style={styles.modalCloseButton}>
              <Ionicons name="close" size={24} color="#333" />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>{t('booking.paymentMethod')}</Text>
            <View style={styles.placeholder} />
          </View>

          <ScrollView style={styles.modalContent} showsVerticalScrollIndicator={false}>
            <View style={styles.paymentMethods}>
              {/* Carte bancaire - paiement en CFA ou EUR */}
              {canPayByCard && (
                <TouchableOpacity
                  style={[
                    styles.paymentMethod,
                    selectedPaymentMethod === 'card' && styles.paymentMethodSelected
                  ]}
                  onPress={() => {
                    setSelectedPaymentMethod('card');
                    setShowPaymentMethodModal(false);
                  }}
                >
                  <View style={styles.paymentMethodContent}>
                    <Ionicons name="card" size={24} color="#2563eb" />
                    <View style={styles.paymentMethodInfo}>
                      <Text style={styles.paymentMethodTitle}>{t('booking.card')}</Text>
                      <Text style={styles.paymentMethodDescription}>
                        {t('booking.cardNetworks')}
                      </Text>
                    </View>
                  </View>
                  <Ionicons 
                    name={selectedPaymentMethod === 'card' ? 'checkmark-circle' : 'ellipse-outline'} 
                    size={20} 
                    color={selectedPaymentMethod === 'card' ? '#e67e22' : '#ccc'} 
                  />
                </TouchableOpacity>
              )}

              {/* Wave */}
              <TouchableOpacity
                style={[
                  styles.paymentMethod,
                  selectedPaymentMethod === 'wave' && styles.paymentMethodSelected
                ]}
                onPress={() => {
                  if (currency !== 'XOF') {
                    Alert.alert(
                      t('booking.currencyRequired'),
                      t('booking.waveCurrencyDesc'),
                      [
                        { text: t('common.cancel'), style: 'cancel' },
                        { text: t('booking.switchToCfa'), onPress: async () => {
                          await changeCurrency('XOF');
                          setSelectedPaymentMethod('wave');
                          setShowPaymentMethodModal(false);
                        } },
                      ]
                    );
                  } else {
                    setSelectedPaymentMethod('wave');
                    setShowPaymentMethodModal(false);
                  }
                }}
              >
                <View style={styles.paymentMethodContent}>
                  <Ionicons name="phone-portrait" size={24} color="#8b5cf6" />
                  <View style={styles.paymentMethodInfo}>
                    <View style={styles.paypalHeader}>
                      <Text style={styles.paymentMethodTitle}>Wave</Text>
                      <View style={styles.recommendedBadge}>
                        <Ionicons name="star" size={10} color="#FFD700" />
                        <Text style={styles.recommendedText}>{t('booking.recommended')}</Text>
                      </View>
                    </View>
                    <Text style={styles.paymentMethodDescription}>
                      {t('booking.waveMobilePayment')}
                    </Text>
                  </View>
                </View>
                <Ionicons 
                  name={selectedPaymentMethod === 'wave' ? 'checkmark-circle' : 'ellipse-outline'} 
                  size={20} 
                  color={selectedPaymentMethod === 'wave' ? '#e67e22' : '#ccc'} 
                />
              </TouchableOpacity>

              {/* Espèces (pas pour Le Plan : la voiture se paie en ligne) */}
              {!planVehicle && (
              <TouchableOpacity
                style={[
                  styles.paymentMethod,
                  selectedPaymentMethod === 'cash' && styles.paymentMethodSelected
                ]}
                onPress={() => {
                  setSelectedPaymentMethod('cash');
                  setPaymentPlan('full'); // Espèces = paiement complet à l'arrivée
                  setShowPaymentMethodModal(false);
                }}
              >
                <View style={styles.paymentMethodContent}>
                  <Ionicons name="cash" size={24} color="#6b7280" />
                  <View style={styles.paymentMethodInfo}>
                    <View style={styles.paypalHeader}>
                      <Text style={styles.paymentMethodTitle}>{t('booking.cash')}</Text>
                      <View style={styles.recommendedBadge}>
                        <Ionicons name="star" size={10} color="#FFD700" />
                        <Text style={styles.recommendedText}>{t('booking.recommended')}</Text>
                      </View>
                    </View>
                    <Text style={styles.paymentMethodDescription}>
                      {t('booking.payFullOnArrival')} ({formatPayment(finalTotal)})
                    </Text>
                  </View>
                </View>
                <Ionicons 
                  name={selectedPaymentMethod === 'cash' ? 'checkmark-circle' : 'ellipse-outline'} 
                  size={20} 
                  color={selectedPaymentMethod === 'cash' ? '#e67e22' : '#ccc'} 
                />
              </TouchableOpacity>
              )}
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  closeButton: {
    padding: 5,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  placeholder: {
    width: 34,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  propertyInfo: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
  },
  propertyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 5,
  },
  propertyTitleLink: {
    textDecorationLine: 'underline',
    color: '#2E7D32',
  },
  propertyLocation: {
    fontSize: 14,
    color: '#666',
    marginBottom: 5,
  },
  propertyPrice: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  identitySection: {
    marginHorizontal: 20,
    marginVertical: 10,
  },
  section: {
    backgroundColor: '#fff',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
  },
  paymentMethodHint: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: -12,
    marginBottom: 12,
  },
  dateSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    padding: 15,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  dateItem: {
    flex: 1,
  },
  dateLabel: {
    fontSize: 14,
    color: '#666',
    marginBottom: 5,
  },
  dateValue: {
    fontSize: 16,
    color: '#333',
    fontWeight: '500',
  },
  guestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  guestLabel: {
    fontSize: 16,
    color: '#333',
  },
  guestControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
  },
  guestButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2E7D32',
    justifyContent: 'center',
    alignItems: 'center',
  },
  guestCount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    minWidth: 20,
    textAlign: 'center',
  },
  messageInput: {
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#f8f9fa',
    textAlignVertical: 'top',
  },
  voucherContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  voucherInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#f8f9fa',
    paddingRight: 40,
  },
  voucherInputValid: {
    borderColor: '#2E7D32',
    backgroundColor: '#f0f9f0',
  },
  voucherInputError: {
    borderColor: '#e74c3c',
    backgroundColor: '#fff5f5',
  },
  voucherLoader: {
    position: 'absolute',
    right: 12,
  },
  voucherIcon: {
    position: 'absolute',
    right: 12,
  },
  voucherError: {
    fontSize: 12,
    color: '#e74c3c',
    marginTop: 4,
  },
  voucherSuccess: {
    fontSize: 12,
    color: '#2E7D32',
    marginTop: 4,
    fontWeight: '500',
  },
  priceBreakdown: {
    gap: 10,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priceLabel: {
    fontSize: 14,
    color: '#666',
  },
  priceValue: {
    fontSize: 14,
    color: '#333',
  },
  discountLabel: {
    fontSize: 14,
    color: '#2E7D32',
    fontWeight: '500',
  },
  discountValue: {
    fontSize: 14,
    color: '#2E7D32',
    fontWeight: 'bold',
  },
  totalRow: {
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    paddingTop: 10,
    marginTop: 10,
  },
  totalLabel: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
  },
  totalValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  feesIncludedNote: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
  },
  // Styles pour les plans de paiement
  paymentPlanContainer: {
    gap: 12,
  },
  paymentPlanOption: {
    borderWidth: 2,
    borderColor: '#e0e0e0',
    borderRadius: 12,
    padding: 16,
    backgroundColor: '#fff',
  },
  paymentPlanSelected: {
    borderColor: '#2E7D32',
    backgroundColor: '#f0f9f0',
  },
  paymentPlanContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  paymentPlanInfo: {
    flex: 1,
    marginLeft: 12,
  },
  paymentPlanTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  paymentPlanTitleSelected: {
    color: '#2E7D32',
  },
  paymentPlanDescription: {
    fontSize: 14,
    color: '#666',
  },
  paymentPlanAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2E7D32',
    marginTop: 4,
  },
  paymentPlanNote: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 4,
    lineHeight: 16,
  },
  paymentPlanDisabled: {
    opacity: 0.5,
  },
  paymentInfoContainer: {
    marginTop: 12,
    padding: 16,
    backgroundColor: '#f8f9fa',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  paymentInfoTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  // Styles pour les options de paiement
  paymentMethods: {
    gap: 12,
  },
  paymentMethod: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 12,
    backgroundColor: '#fff',
  },
  paymentMethodSelected: {
    borderColor: '#e67e22',
    backgroundColor: '#fef7f0',
  },
  paymentMethodContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  paymentMethodInfo: {
    marginLeft: 12,
    flex: 1,
  },
  paymentMethodTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  paypalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  recommendedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFD700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    gap: 3,
  },
  recommendedText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#856404',
  },
  paymentMethodDescription: {
    fontSize: 14,
    color: '#666',
    marginBottom: 2,
  },
  paypalNote: {
    fontSize: 12,
    color: '#10b981',
    fontWeight: '500',
    marginTop: 2,
  },
  paypalInfoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 12,
    padding: 12,
    backgroundColor: '#e8f4f8',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#0070ba',
  },
  paypalInfoText: {
    marginLeft: 8,
    fontSize: 13,
    color: '#0070ba',
    flex: 1,
    lineHeight: 18,
  },
  securityInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    padding: 12,
    backgroundColor: '#f0f9ff',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#10b981',
  },
  securityText: {
    marginLeft: 8,
    fontSize: 14,
    color: '#10b981',
    fontWeight: '500',
  },
  // Styles pour les formulaires de paiement
  paymentForm: {
    marginTop: 16,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  inputGroup: {
    flex: 1,
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: '#fff',
    color: '#000',
  },
  selectContainer: {
    flex: 1,
  },
  // Styles pour le paiement en espèces
  cashInfo: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  cashTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
    marginTop: 12,
    marginBottom: 8,
  },
  cashDescription: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 20,
  },
  cashAmount: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  cashAmountLabel: {
    fontSize: 16,
    color: '#374151',
    marginRight: 8,
  },
  cashAmountValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  footer: {
    padding: 20,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  bookButton: {
    backgroundColor: '#2E7D32',
    paddingVertical: 15,
    borderRadius: 10,
    alignItems: 'center',
  },
  bookButtonDisabled: {
    backgroundColor: '#ccc',
  },
  bookButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  // Styles pour le sélecteur de méthode de paiement
  paymentMethodSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: '#f8f9fa',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  paymentMethodSelectorContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  paymentMethodSelectorText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  // Styles pour le modal de sélection de méthode de paiement
  modalContainer: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalCloseButton: {
    padding: 5,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  modalContent: {
    flex: 1,
    padding: 20,
  },
  stripePendingBox: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },
  stripePendingText: {
    color: '#1e3a8a',
    fontSize: 14,
    lineHeight: 20,
  },
  stripeStatusText: {
    color: '#1e40af',
    fontSize: 13,
    marginTop: 4,
  },
  stripePendingCountdown: {
    color: '#1e40af',
    fontSize: 13,
    fontWeight: '600',
  },
  stripePendingActions: {
    flexDirection: 'row',
    gap: 8,
  },
  stripeActionButton: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stripeActionPrimary: {
    backgroundColor: '#2563eb',
  },
  stripeActionPrimaryText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 13,
  },
  stripeActionDanger: {
    backgroundColor: '#fee2e2',
    borderWidth: 1,
    borderColor: '#fca5a5',
  },
  stripeActionDangerText: {
    color: '#b91c1c',
    fontWeight: '600',
    fontSize: 13,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  cardSuccessOkButton: {
    marginTop: 16,
    backgroundColor: '#e67e22',
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 12,
  },
  cardSuccessOkButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});

export default BookingModal;
