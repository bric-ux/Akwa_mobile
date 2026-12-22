import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../services/supabase';
import { bookingsPaidOnline, fetchTeamIds, isPayoutOwed, isTeamPayout } from '../lib/payoutOwed';
import { useAuth } from '../services/AuthContext';
import { formatPrice } from '../utils/priceCalculator';
import { calculateHostNetAmount } from '../lib/hostNetAmount';
import { resolveBookingAmounts, type StoredCalculationDetails } from '../lib/bookingAmounts';
import { fetchBookingCalculationDetails } from '../lib/bookingCalculationDetails';

interface PropertyPayout {
  id: string;
  booking_id: string;
  host_id: string;
  /** Pénalités « pending » à déduire du versement hôte (FCFA) */
  penalty_pending_total?: number;
  total_amount: number;
  commission_amount: number;
  host_amount: number;
  admin_payment_status: 'pending' | 'paid';
  admin_paid_at: string | null;
  scheduled_for: string;
  created_at: string;
  booking: {
    id: string;
    check_in_date: string;
    check_out_date: string;
    total_price: number;
    discount_amount: number;
    status: string;
    host_net_amount: number | null;
    cash_due_amount?: number | null;
    properties: {
      id: string;
      title: string;
      price_per_night: number;
      cleaning_fee: number;
      taxes: number;
      free_cleaning_min_days: number | null;
    };
    guest_profile: {
      first_name: string;
      last_name: string;
      email: string;
      phone: string;
    };
    host_profile: {
      first_name: string;
      last_name: string;
      email: string;
      phone: string;
    };
    payment: {
      id: string;
      amount: number;
      payment_method: string;
      status: string;
      paid_at: string | null;
    };
  };
}

interface VehiclePayout {
  id: string;
  booking_id: string;
  owner_id: string;
  penalty_pending_total?: number;
  total_amount: number;
  commission_amount: number;
  owner_amount: number;
  admin_payment_status: 'pending' | 'paid';
  admin_paid_at: string | null;
  scheduled_for: string;
  created_at: string;
  booking: {
    id: string;
    start_date: string;
    end_date: string;
    rental_days: number;
    daily_rate: number;
    total_price: number;
    discount_amount: number;
    status: string;
    host_net_amount: number | null;
    cash_due_amount?: number | null;
    vehicles: {
      id: string;
      title: string;
      brand: string;
      model: string;
      price_per_day: number;
    };
    renter_profile: {
      first_name: string;
      last_name: string;
      email: string;
      phone: string;
    };
    owner_profile: {
      first_name: string;
      last_name: string;
      email: string;
      phone: string;
    };
  };
}

interface HotelPayout {
  id: string;
  booking_id: string;
  host_id: string;
  penalty_pending_total?: number;
  total_amount: number;
  commission_amount: number;
  host_amount: number;
  admin_payment_status: 'pending' | 'paid';
  admin_paid_at: string | null;
  scheduled_for: string;
  created_at: string;
  booking: {
    id: string;
    check_in_date: string;
    check_out_date: string;
    total_price: number;
    status: string;
    host_net_amount: number | null;
    cash_due_amount?: number | null;
    payment_method: string | null;
    paid_at: string | null;
    establishment: {
      id: string;
      title: string;
      host_id: string;
    };
    guest_profile: {
      first_name: string;
      last_name: string;
      email: string;
      phone: string;
    };
    host_profile: {
      first_name: string;
      last_name: string;
      email: string;
      phone: string;
    };
  };
}

type PayoutItem =
  | (PropertyPayout & { type: 'property' })
  | (VehiclePayout & { type: 'vehicle' })
  | (HotelPayout & { type: 'hotel' });

function payoutTableName(type: PayoutItem['type']) {
  if (type === 'property') return 'host_payouts';
  if (type === 'hotel') return 'hotel_payouts';
  return 'vehicle_payouts';
}

function payoutGrossAmount(p: PayoutItem): number {
  return p.type === 'vehicle' ? p.owner_amount : p.host_amount;
}

function getNetHostAmountAfterPenalty(p: PayoutItem): number {
  const gross = payoutGrossAmount(p);
  const pen = p.penalty_pending_total ?? 0;
  return Math.max(0, gross - pen);
}

function payoutTitle(p: PayoutItem): string {
  if (p.type === 'property') return p.booking?.properties?.title || 'Résidence';
  if (p.type === 'hotel') return p.booking?.establishment?.title || 'Hôtel';
  return `${p.booking?.vehicles?.brand || ''} ${p.booking?.vehicles?.model || ''}`.trim() || 'Véhicule';
}

function payoutRecipientName(p: PayoutItem): string {
  if (p.type === 'vehicle') {
    return `${p.booking?.owner_profile?.first_name || ''} ${p.booking?.owner_profile?.last_name || ''}`.trim();
  }
  const name = `${p.booking?.host_profile?.first_name || ''} ${p.booking?.host_profile?.last_name || ''}`.trim();
  const cohost = (p as { cohost_payout?: { host_name: string } | null }).cohost_payout;
  return cohost ? `${name} · versement au co-hôte (hôte : ${cohost.host_name})` : name;
}

function payoutTypeLabel(type: PayoutItem['type']): string {
  if (type === 'property') return 'Résidence meublée';
  if (type === 'hotel') return 'Hôtel';
  return 'Location de véhicule';
}

const AdminPayoutsScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user } = useAuth();
  const [payouts, setPayouts] = useState<PayoutItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'property' | 'vehicle' | 'hotel'>('all');
  const [selectedPayout, setSelectedPayout] = useState<PayoutItem | null>(null);
  const [frozenDetails, setFrozenDetails] = useState<{ bookingId: string; details: StoredCalculationDetails | null } | null>(null);
  const propertyBookingId = selectedPayout?.type === 'property' ? selectedPayout.booking?.id : undefined;
  useEffect(() => {
    if (!propertyBookingId) return;
    let cancelled = false;
    void fetchBookingCalculationDetails(propertyBookingId).then((details) => {
      if (!cancelled) setFrozenDetails({ bookingId: propertyBookingId, details });
    });
    return () => {
      cancelled = true;
    };
  }, [propertyBookingId]);
  const [detailsModalVisible, setDetailsModalVisible] = useState(false);
  const [processingPayment, setProcessingPayment] = useState(false);
  const [showMarkAsPaidStep, setShowMarkAsPaidStep] = useState(false);
  const [selectedAdminPaymentMethod, setSelectedAdminPaymentMethod] = useState<string>('bank_transfer');
  const [adminPaymentInfo, setAdminPaymentInfo] = useState({
    bankReference: '',
    bankName: '',
    phoneNumber: '',
    transactionRef: '',
    note: '',
    otherDetails: '',
  });

  useEffect(() => {
    loadPayouts();
  }, [statusFilter, typeFilter]);

  const isEligibleForPayment = (payout: PayoutItem): boolean => {
    const now = new Date();
    const scheduledDate = new Date(payout.scheduled_for);
    return now >= scheduledDate;
  };

  const loadPayouts = async () => {
    setLoading(true);
    try {
      const allPayouts: PayoutItem[] = [];

      // Charger les payouts de propriétés
      if (typeFilter === 'all' || typeFilter === 'property') {
        // D'abord, vérifier combien de payouts existent au total
        // Essayer avec une requête simple d'abord
        const { count: totalPayoutsCount, error: countError } = await supabase
          .from('host_payouts')
          .select('*', { count: 'exact', head: true });
        
        if (countError) {
          console.error('❌ [AdminPayouts] Erreur comptage payouts:', countError);
          console.error('❌ [AdminPayouts] Détails erreur comptage:', JSON.stringify(countError, null, 2));
        } else {
          console.log('📊 [AdminPayouts] Total payouts propriétés dans la DB:', totalPayoutsCount || 0);
        }
        
        // Vérifier aussi avec une requête qui récupère les IDs seulement
        const { data: payoutIds, error: idsError } = await supabase
          .from('host_payouts')
          .select('id, booking_id, admin_payment_status')
          .limit(5);
        
        if (idsError) {
          console.error('❌ [AdminPayouts] Erreur récupération IDs payouts:', idsError);
        } else {
          console.log('📊 [AdminPayouts] Exemples de payouts (IDs seulement):', payoutIds?.length || 0);
          if (payoutIds && payoutIds.length > 0) {
            console.log('📊 [AdminPayouts] Premier payout ID:', payoutIds[0]);
          }
        }

        // Essayer d'abord une requête simple pour voir si les payouts existent
        let propertyPayoutsQuery = supabase
          .from('host_payouts')
          .select(`
            id,
            booking_id,
            payment_id,
            host_id,
            beneficiary_user_id,
            total_amount,
            commission_amount,
            host_amount,
            admin_payment_status,
            scheduled_for,
            created_at
          `)
          .order('scheduled_for', { ascending: false });

        if (statusFilter === 'pending') {
          propertyPayoutsQuery = propertyPayoutsQuery.eq('admin_payment_status', 'pending');
        } else if (statusFilter === 'paid') {
          propertyPayoutsQuery = propertyPayoutsQuery.eq('admin_payment_status', 'paid');
        }

        const { data: propertyPayouts, error: propertyError } = await propertyPayoutsQuery;
        
        // Si on a des payouts, enrichir avec les relations séparément
        if (propertyPayouts && propertyPayouts.length > 0) {
          console.log('📊 [AdminPayouts] Payouts trouvés (sans relations):', propertyPayouts.length);
          
          // Enrichir chaque payout avec les données de booking et payment
          const enrichedPayouts = await Promise.all(
            propertyPayouts.map(async (payout: any) => {
              // Récupérer le booking
              const { data: booking } = await supabase
                .from('bookings')
                .select(`
                  id,
                  check_in_date,
                  check_out_date,
                  total_price,
                  discount_amount,
                  original_total,
                  created_at,
                  status,
                  host_net_amount,
                  cash_due_amount,
                  guest_id,
                  properties:properties(
                    id,
                    title,
                    price_per_night,
                    cleaning_fee,
                    taxes,
                    free_cleaning_min_days,
                    host_id
                  )
                `)
                .eq('id', payout.booking_id)
                .single();
              
              // Récupérer le payment
              const { data: payment } = await supabase
                .from('payments')
                .select('id, amount, payment_method, status, paid_at')
                .eq('id', payout.payment_id)
                .single();
              
              // Récupérer les profils
              const [guestRes, hostRes, penaltyRes] = await Promise.all([
                booking?.guest_id ? supabase
                  .from('profiles')
                  .select('user_id, first_name, last_name, email, phone')
                  .eq('user_id', booking.guest_id)
                  .maybeSingle() : Promise.resolve({ data: null }),
                // Co-hôte désigné : on affiche (et on paie) la personne désignée.
                supabase
                  .from('profiles')
                  .select('user_id, first_name, last_name, email, phone')
                  .eq('user_id', payout.beneficiary_user_id || payout.host_id)
                  .maybeSingle(),
                supabase
                  .from('penalty_tracking')
                  .select('penalty_amount, status')
                  .eq('host_id', payout.host_id)
                  .eq('booking_id', payout.booking_id)
                  .is('vehicle_booking_id', null),
              ]);

              const penaltyPendingTotal = (penaltyRes.data || [])
                .filter((row: { status: string }) => row.status === 'pending')
                .reduce(
                  (s: number, row: { penalty_amount: number }) =>
                    s + Number(row.penalty_amount || 0),
                  0
                );
              
              let cohostPayout: { host_name: string } | null = null;
              if (payout.beneficiary_user_id) {
                const { data: owner } = await supabase
                  .from('profiles')
                  .select('first_name, last_name')
                  .eq('user_id', payout.host_id)
                  .maybeSingle();
                cohostPayout = { host_name: `${owner?.first_name || ''} ${owner?.last_name || ''}`.trim() || 'hôte' };
              }

              return {
                ...payout,
                cohost_payout: cohostPayout,
                penalty_pending_total: penaltyPendingTotal,
                booking: booking ? {
                  ...booking,
                  guest_profile: guestRes.data,
                  host_profile: hostRes.data,
                  payment: payment,
                } : null,
                type: 'property' as const,
              };
            })
          );
          
          // Remplacer propertyPayouts par les payouts enrichis
          propertyPayouts.length = 0;
          propertyPayouts.push(...enrichedPayouts);
        }

        if (propertyError) {
          console.error('❌ Erreur chargement payouts propriétés:', propertyError);
          console.error('❌ Détails erreur:', JSON.stringify(propertyError, null, 2));
          
          // Essayer une requête simplifiée pour diagnostiquer
          const { data: simplePayouts, error: simpleError } = await supabase
            .from('host_payouts')
            .select('*')
            .limit(5);
          
          if (simpleError) {
            console.error('❌ Erreur même avec requête simple:', simpleError);
          } else {
            console.log('📊 [AdminPayouts] Payouts trouvés avec requête simple:', simplePayouts?.length || 0);
          }
        } else {
          console.log('📊 [AdminPayouts] Payouts propriétés trouvés (après enrichissement):', propertyPayouts?.length || 0);
          if (propertyPayouts && propertyPayouts.length > 0) {
            console.log('📊 [AdminPayouts] Premier payout enrichi:', JSON.stringify(propertyPayouts[0], null, 2));
            
            // Ajouter les payouts enrichis à la liste
            propertyPayouts.forEach((payout) => {
              allPayouts.push(payout);
            });
          }
        }
      }

      // Charger les payouts de véhicules
      if (typeFilter === 'all' || typeFilter === 'vehicle') {
        let vehiclePayoutsQuery = supabase
          .from('vehicle_payouts')
          .select(`
            *,
            booking:vehicle_bookings(
              id,
              start_date,
              end_date,
              rental_days,
              daily_rate,
              total_price,
              discount_amount,
              status,
              host_net_amount,
              cash_due_amount,
              renter_id,
              vehicles:vehicles(
                id,
                title,
                brand,
                model,
                price_per_day,
                owner_id
              )
            )
          `)
          .order('scheduled_for', { ascending: false });

        if (statusFilter === 'pending') {
          vehiclePayoutsQuery = vehiclePayoutsQuery.eq('admin_payment_status', 'pending');
        } else if (statusFilter === 'paid') {
          vehiclePayoutsQuery = vehiclePayoutsQuery.eq('admin_payment_status', 'paid');
        }

        const { data: vehiclePayouts, error: vehicleError } = await vehiclePayoutsQuery;

        if (vehicleError) {
          console.error('Erreur chargement payouts véhicules:', vehicleError);
        } else {
          console.log('📊 [AdminPayouts] Payouts véhicules trouvés:', vehiclePayouts?.length || 0);
          if (vehiclePayouts && vehiclePayouts.length > 0) {
            // Enrichir avec les profils (requêtes séparées)
            const enrichedVehiclePayouts = await Promise.all(
              vehiclePayouts.map(async (payout: any) => {
                const [renterRes, ownerRes, penaltyRes] = await Promise.all([
                  supabase
                    .from('profiles')
                    .select('user_id, first_name, last_name, email, phone')
                    .eq('user_id', payout.booking?.renter_id)
                    .maybeSingle(),
                  supabase
                    .from('profiles')
                    .select('user_id, first_name, last_name, email, phone')
                    .eq('user_id', payout.booking?.vehicles?.owner_id)
                    .maybeSingle(),
                  supabase
                    .from('penalty_tracking')
                    .select('penalty_amount, status')
                    .eq('host_id', payout.owner_id)
                    .eq('vehicle_booking_id', payout.booking_id),
                ]);

                const penaltyPendingTotal = (penaltyRes.data || [])
                  .filter((row: { status: string }) => row.status === 'pending')
                  .reduce(
                    (s: number, row: { penalty_amount: number }) =>
                      s + Number(row.penalty_amount || 0),
                    0
                  );

                return {
                  ...payout,
                  penalty_pending_total: penaltyPendingTotal,
                  booking: {
                    ...payout.booking,
                    renter_profile: renterRes.data,
                    owner_profile: ownerRes.data,
                  },
                  type: 'vehicle' as const,
                };
              })
            );

            enrichedVehiclePayouts.forEach((payout) => {
              allPayouts.push(payout);
            });
          }
        }
      }

      // Charger les payouts hôtels
      if (typeFilter === 'all' || typeFilter === 'hotel') {
        let hotelPayoutsQuery = supabase
          .from('hotel_payouts')
          .select(`
            *,
            booking:hotel_bookings(
              id,
              check_in_date,
              check_out_date,
              total_price,
              status,
              host_net_amount,
              cash_due_amount,
              guest_id,
              payment_method,
              paid_at,
              establishment:hotel_establishments(
                id,
                title,
                host_id
              )
            )
          `)
          .order('scheduled_for', { ascending: false });

        if (statusFilter === 'pending') {
          hotelPayoutsQuery = hotelPayoutsQuery.eq('admin_payment_status', 'pending');
        } else if (statusFilter === 'paid') {
          hotelPayoutsQuery = hotelPayoutsQuery.eq('admin_payment_status', 'paid');
        }

        const { data: hotelPayouts, error: hotelError } = await hotelPayoutsQuery;

        if (hotelError) {
          console.error('Erreur chargement payouts hôtels:', hotelError);
        } else if (hotelPayouts && hotelPayouts.length > 0) {
          const enrichedHotelPayouts = await Promise.all(
            hotelPayouts.map(async (payout: any) => {
              const [guestRes, hostRes] = await Promise.all([
                supabase
                  .from('profiles')
                  .select('user_id, first_name, last_name, email, phone')
                  .eq('user_id', payout.booking?.guest_id)
                  .maybeSingle(),
                supabase
                  .from('profiles')
                  .select('user_id, first_name, last_name, email, phone')
                  .eq('user_id', payout.host_id || payout.booking?.establishment?.host_id)
                  .maybeSingle(),
              ]);

              return {
                ...payout,
                penalty_pending_total: 0,
                booking: {
                  ...payout.booking,
                  guest_profile: guestRes.data,
                  host_profile: hostRes.data,
                },
                type: 'hotel' as const,
              };
            })
          );

          enrichedHotelPayouts.forEach((payout) => {
            allPayouts.push(payout);
          });
        }
      }

      // Ne garder que ce qui est réellement dû : argent reçu en ligne et réservation non annulée.
      // Espèces : l'hôte a encaissé lui-même. Annulée : se règle dans Remboursements.
      const [propPaid, vehPaid, team] = await Promise.all([
        bookingsPaidOnline('property', allPayouts.filter((p: any) => p.type === 'property').map((p: any) => p.booking_id)),
        bookingsPaidOnline('vehicle', allPayouts.filter((p: any) => p.type === 'vehicle').map((p: any) => p.booking_id)),
        fetchTeamIds(),
      ]);
      const owed = allPayouts.filter((p: any) => {
        // Données de test : versements des comptes de l'équipe masqués.
        if (isTeamPayout(p, team)) return false;
        if (p.type === 'hotel') return true;
        const paid = (p.type === 'vehicle' ? vehPaid : propPaid).has(p.booking_id);
        return isPayoutOwed(p.admin_payment_status, p.booking?.status, paid);
      });
      allPayouts.length = 0;
      allPayouts.push(...owed);

      // Trier par date prévue (plus récent en premier)
      allPayouts.sort((a, b) => 
        new Date(b.scheduled_for).getTime() - new Date(a.scheduled_for).getTime()
      );

      setPayouts(allPayouts);
    } catch (error) {
      console.error('Erreur chargement payouts:', error);
      Alert.alert('Erreur', 'Impossible de charger les paiements');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadPayouts();
  };

  const ADMIN_PAYMENT_METHODS = [
    { value: 'bank_transfer', label: 'Virement bancaire', icon: 'business' },
    { value: 'wave', label: 'Wave', icon: 'wallet' },
    { value: 'cash', label: 'Espèces', icon: 'cash' },
    { value: 'other', label: 'Autre', icon: 'ellipsis-horizontal' },
  ] as const;

  const handleMarkAsPaid = (payout: PayoutItem) => {
    if (!user) return;
    setSelectedAdminPaymentMethod('bank_transfer');
    setAdminPaymentInfo({ bankReference: '', bankName: '', phoneNumber: '', transactionRef: '', note: '', otherDetails: '' });
    setShowMarkAsPaidStep(true);
  };

  const buildAdminPaymentReference = (): string => {
    const info = adminPaymentInfo;
    switch (selectedAdminPaymentMethod) {
      case 'bank_transfer':
        return [info.bankReference, info.bankName].filter(Boolean).join(' | ');
      case 'wave':
        return [info.phoneNumber, info.transactionRef].filter(Boolean).join(' | ');
      case 'cash':
        return info.note || 'Paiement espèces';
      case 'other':
        return info.otherDetails || 'Non spécifié';
      default:
        return '';
    }
  };

  const validateAdminPaymentInfo = (): boolean => {
    switch (selectedAdminPaymentMethod) {
      case 'bank_transfer':
        if (!adminPaymentInfo.bankReference.trim()) {
          Alert.alert('Erreur', 'Veuillez renseigner la référence du virement');
          return false;
        }
        break;
      case 'wave':
        if (!adminPaymentInfo.phoneNumber.trim()) {
          Alert.alert('Erreur', 'Veuillez renseigner le numéro auquel le paiement a été envoyé');
          return false;
        }
        if (adminPaymentInfo.phoneNumber.replace(/\D/g, '').length < 8) {
          Alert.alert('Erreur', 'Veuillez entrer un numéro de téléphone valide');
          return false;
        }
        break;
      case 'cash':
        if (!adminPaymentInfo.note.trim()) {
          Alert.alert('Erreur', 'Veuillez ajouter une note (ex: reçu, date, lieu)');
          return false;
        }
        break;
      case 'other':
        if (!adminPaymentInfo.otherDetails.trim()) {
          Alert.alert('Erreur', 'Veuillez préciser les détails du paiement');
          return false;
        }
        break;
    }
    return true;
  };

  const handleConfirmMarkAsPaid = async () => {
    if (!user || !selectedPayout) return;
    if (!validateAdminPaymentInfo()) return;

    setProcessingPayment(true);
    try {
      const paymentReference = buildAdminPaymentReference();
      const tableName = payoutTableName(selectedPayout.type);
      const { error } = await supabase
        .from(tableName)
        .update({
          admin_payment_status: 'paid',
          admin_paid_at: new Date().toISOString(),
          admin_paid_by: user.id,
          admin_payment_method: selectedAdminPaymentMethod,
          admin_payment_reference: paymentReference || null,
        })
        .eq('id', selectedPayout.id);

      if (error) {
        throw error;
      }

      Alert.alert('Succès', 'Paiement marqué comme effectué');
      await loadPayouts();
      setDetailsModalVisible(false);
      setShowMarkAsPaidStep(false);
      setAdminPaymentInfo({ bankReference: '', bankName: '', phoneNumber: '', transactionRef: '', note: '', otherDetails: '' });
    } catch (error: any) {
      console.error('Erreur marquage paiement:', error);
      Alert.alert('Erreur', error.message || 'Impossible de marquer le paiement');
    } finally {
      setProcessingPayment(false);
    }
  };

  const handleSendAkwaHomeInvoice = async (payout: PayoutItem) => {
    if (!user) return;

    setProcessingPayment(true);
    try {
      const title = payoutTitle(payout);
      
      const dates = payout.type === 'vehicle'
        ? `${formatDate(payout.booking.start_date)} - ${formatDate(payout.booking.end_date)}`
        : `${formatDate(payout.booking.check_in_date)} - ${formatDate(payout.booking.check_out_date)}`;

      const recipientName = payoutRecipientName(payout);

      // Appeler la fonction send-email pour générer et envoyer le PDF
      const { error: emailError } = await supabase.functions.invoke('send-email', {
        body: {
          type: 'akwahome_revenue_invoice',
          to: user.email || 'admin@akwahome.com',
          data: {
            payoutId: payout.id,
            bookingId: payout.booking_id,
            serviceType: payout.type,
            title: title,
            dates: dates,
            recipientName: recipientName,
            totalAmount: payout.total_amount,
            commissionAmount: payout.commission_amount,
            commissionRate: (payout as any).commission_rate || 0,
            hostAmount: payoutGrossAmount(payout),
            scheduledFor: payout.scheduled_for,
            paidAt: payout.admin_paid_at,
            paymentStatus: payout.admin_payment_status,
          },
        },
      });

      if (emailError) {
        throw emailError;
      }

      Alert.alert(
        'Succès',
        `La facture du gain AkwaHome a été envoyée par email à ${user.email || 'admin@akwahome.com'}.`,
        [{ text: 'OK' }]
      );
    } catch (error: any) {
      console.error('Erreur envoi facture gain AkwaHome:', error);
      Alert.alert(
        'Erreur',
        error.message || 'Impossible d\'envoyer la facture. Veuillez réessayer.'
      );
    } finally {
      setProcessingPayment(false);
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const formatDateTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid':
        return '#10b981';
      case 'pending':
        return '#f59e0b';
      default:
        return '#666';
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'paid':
        return 'Paiement effectué';
      case 'pending':
        return 'En attente';
      default:
        return status;
    }
  };

  const handleViewDetails = (payout: PayoutItem) => {
    setSelectedPayout(payout);
    setDetailsModalVisible(true);
  };

  const calculateRefundInfo = (payout: PayoutItem) => {
    // Vérifier s'il y a des remboursements pour cette réservation
    // Si l'argent n'a pas encore été versé (admin_payment_status = 'pending'), 
    // alors AkwaHome doit rembourser
    const isPaid = payout.admin_payment_status === 'paid';
    return {
      shouldAkwaHomeRefund: !isPaid,
      isPaid,
    };
  };

  if (loading && !refreshing) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color="#333" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Paiements hôtes/propriétaires</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2E7D32" />
        </View>
      </SafeAreaView>
    );
  }

  const pendingCount = payouts.filter(p => p.admin_payment_status === 'pending' && isEligibleForPayment(p)).length;
  const paidCount = payouts.filter(p => p.admin_payment_status === 'paid').length;
  const totalPendingAmount = payouts
    .filter(p => p.admin_payment_status === 'pending' && isEligibleForPayment(p))
    .reduce((sum, p) => sum + getNetHostAmountAfterPenalty(p), 0);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Paiements hôtes/propriétaires</Text>
        <TouchableOpacity onPress={loadPayouts} style={styles.refreshButton}>
          <Ionicons name="refresh" size={24} color="#2E7D32" />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Statistiques */}
        <View style={styles.statsContainer}>
          <View style={[styles.statCard, styles.statCardPending]}>
            <Ionicons name="time-outline" size={32} color="#f59e0b" />
            <Text style={styles.statValue}>{pendingCount}</Text>
            <Text style={styles.statLabel}>En attente</Text>
            <Text style={styles.statAmount}>{formatPrice(totalPendingAmount)}</Text>
          </View>
          
          <View style={[styles.statCard, styles.statCardPaid]}>
            <Ionicons name="checkmark-circle-outline" size={32} color="#10b981" />
            <Text style={styles.statValue}>{paidCount}</Text>
            <Text style={styles.statLabel}>Payés</Text>
          </View>
        </View>

        {/* Filtres */}
        <View style={styles.filtersContainer}>
          <Text style={styles.filterSectionTitle}>Type de service</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
            <TouchableOpacity
              style={[styles.filterButton, typeFilter === 'all' && styles.filterButtonActive]}
              onPress={() => setTypeFilter('all')}
            >
              <Text style={[styles.filterText, typeFilter === 'all' && styles.filterTextActive]}>
                Tous
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterButton, typeFilter === 'property' && styles.filterButtonActive]}
              onPress={() => setTypeFilter('property')}
            >
              <Ionicons 
                name="home-outline" 
                size={16} 
                color={typeFilter === 'property' ? '#fff' : '#666'} 
                style={{ marginRight: 4 }}
              />
              <Text style={[styles.filterText, typeFilter === 'property' && styles.filterTextActive]}>
                Résidences
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterButton, typeFilter === 'hotel' && styles.filterButtonActive]}
              onPress={() => setTypeFilter('hotel')}
            >
              <Ionicons 
                name="business-outline" 
                size={16} 
                color={typeFilter === 'hotel' ? '#fff' : '#666'} 
                style={{ marginRight: 4 }}
              />
              <Text style={[styles.filterText, typeFilter === 'hotel' && styles.filterTextActive]}>
                Hôtels
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterButton, typeFilter === 'vehicle' && styles.filterButtonActive]}
              onPress={() => setTypeFilter('vehicle')}
            >
              <Ionicons 
                name="car-outline" 
                size={16} 
                color={typeFilter === 'vehicle' ? '#fff' : '#666'} 
                style={{ marginRight: 4 }}
              />
              <Text style={[styles.filterText, typeFilter === 'vehicle' && styles.filterTextActive]}>
                Véhicules
              </Text>
            </TouchableOpacity>
          </ScrollView>

          <Text style={styles.filterSectionTitle}>Statut de paiement</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
            <TouchableOpacity
              style={[styles.filterButton, statusFilter === 'all' && styles.filterButtonActive]}
              onPress={() => setStatusFilter('all')}
            >
              <Text style={[styles.filterText, statusFilter === 'all' && styles.filterTextActive]}>
                Tous
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterButton, statusFilter === 'pending' && styles.filterButtonActive]}
              onPress={() => setStatusFilter('pending')}
            >
              <Text style={[styles.filterText, statusFilter === 'pending' && styles.filterTextActive]}>
                En attente
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterButton, statusFilter === 'paid' && styles.filterButtonActive]}
              onPress={() => setStatusFilter('paid')}
            >
              <Text style={[styles.filterText, statusFilter === 'paid' && styles.filterTextActive]}>
                Payés
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* Liste des paiements */}
        <Text style={styles.sectionTitle}>
          Paiements ({payouts.length})
        </Text>

        {payouts.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="cash-outline" size={64} color="#ccc" />
            <Text style={styles.emptyText}>Aucun paiement trouvé</Text>
            <Text style={styles.emptySubtext}>Ajustez les filtres pour voir plus de résultats</Text>
          </View>
        ) : (
          payouts.map((payout) => {
            const statusColor = getStatusColor(payout.admin_payment_status);
            const eligible = isEligibleForPayment(payout);
            const title = payoutTitle(payout);
            const recipientName = payoutRecipientName(payout);
            const grossAmount = payoutGrossAmount(payout);
            const amount = getNetHostAmountAfterPenalty(payout);
            const penaltyPart = payout.penalty_pending_total ?? 0;
            const iconName =
              payout.type === 'property' ? 'home-outline' : payout.type === 'hotel' ? 'business-outline' : 'car-outline';
            const iconColor =
              payout.type === 'property' ? '#3498db' : payout.type === 'hotel' ? '#7c3aed' : '#e67e22';

            return (
              <TouchableOpacity
                key={payout.id}
                style={styles.payoutCard}
                onPress={() => handleViewDetails(payout)}
              >
                <View style={styles.payoutHeader}>
                  <View style={styles.payoutTitleContainer}>
                    <Ionicons 
                      name={iconName} 
                      size={20} 
                      color={iconColor} 
                    />
                    <View style={styles.payoutTitleText}>
                      <Text style={styles.payoutTitle} numberOfLines={1}>
                        {title}
                      </Text>
                      <Text style={styles.payoutType}>
                        {payoutTypeLabel(payout.type)}
                      </Text>
                    </View>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: statusColor + '20' }]}>
                    <Text style={[styles.statusText, { color: statusColor }]}>
                      {getStatusLabel(payout.admin_payment_status)}
                    </Text>
                  </View>
                </View>

                <View style={styles.payoutDetails}>
                  <View style={styles.detailRow}>
                    <Ionicons name="person-outline" size={16} color="#666" />
                    <Text style={styles.detailText} numberOfLines={1}>
                      {recipientName}
                    </Text>
                  </View>
                  
                  <View style={styles.detailRow}>
                    <Ionicons name="calendar-outline" size={16} color="#666" />
                    <Text style={styles.detailText}>
                      {payout.type === 'vehicle' 
                        ? `${formatDate(payout.booking.start_date)} - ${formatDate(payout.booking.end_date)}`
                        : `${formatDate(payout.booking.check_in_date)} - ${formatDate(payout.booking.check_out_date)}`
                      }
                    </Text>
                  </View>

                  <View style={styles.detailRow}>
                    <Ionicons name="cash-outline" size={16} color="#666" />
                    <Text style={styles.detailText}>
                      Montant net à verser: <Text style={styles.amountText}>{formatPrice(amount)}</Text>
                    </Text>
                  </View>
                  {penaltyPart > 0 && (
                    <View style={styles.detailRow}>
                      <Ionicons name="remove-circle-outline" size={16} color="#b45309" />
                      <Text style={[styles.detailText, { color: '#92400e', fontSize: 13 }]}>
                        Déduction pénalité (en attente) : −{formatPrice(penaltyPart)} · Brut : {formatPrice(grossAmount)}
                      </Text>
                    </View>
                  )}

                  {payout.admin_payment_status === 'pending' && (
                    <View style={styles.detailRow}>
                      <Ionicons name="time-outline" size={16} color="#666" />
                      <Text style={styles.detailText}>
                        Éligible: {eligible ? '✅ Oui' : `⏳ ${formatDate(payout.scheduled_for)}`}
                      </Text>
                    </View>
                  )}

                  {payout.admin_paid_at && (
                    <View style={styles.detailRow}>
                      <Ionicons name="checkmark-circle-outline" size={16} color="#10b981" />
                      <Text style={styles.detailText}>
                        Payé le: {formatDateTime(payout.admin_paid_at)}
                      </Text>
                    </View>
                  )}
                </View>

                <View style={styles.viewDetailsButton}>
                  <Text style={styles.viewDetailsText}>Voir les détails</Text>
                  <Ionicons name="chevron-forward" size={20} color="#2E7D32" />
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* Modal de détails */}
      <Modal
        visible={detailsModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => {
          setDetailsModalVisible(false);
          setShowMarkAsPaidStep(false);
          setAdminPaymentInfo({ bankReference: '', bankName: '', phoneNumber: '', transactionRef: '', note: '', otherDetails: '' });
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Détails du paiement</Text>
              <TouchableOpacity onPress={() => {
                setDetailsModalVisible(false);
                setShowMarkAsPaidStep(false);
                setAdminPaymentInfo({ bankReference: '', bankName: '', phoneNumber: '', transactionRef: '', note: '', otherDetails: '' });
              }}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>

            {selectedPayout && (
              <ScrollView style={styles.modalBody}>
                {/* Informations générales */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>Informations générales</Text>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Type</Text>
                    <View style={styles.infoValueContainer}>
                      <Ionicons 
                        name={selectedPayout.type === 'property' ? 'home-outline' : selectedPayout.type === 'hotel' ? 'business-outline' : 'car-outline'} 
                        size={16} 
                        color={selectedPayout.type === 'property' ? '#3498db' : selectedPayout.type === 'hotel' ? '#7c3aed' : '#e67e22'} 
                      />
                      <Text style={styles.infoValue}>
                        {payoutTypeLabel(selectedPayout.type)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Titre</Text>
                    <Text style={styles.infoValue}>
                      {payoutTitle(selectedPayout)}
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Statut de paiement</Text>
                    <View style={[styles.statusBadge, { backgroundColor: getStatusColor(selectedPayout.admin_payment_status) + '20' }]}>
                      <Text style={[styles.statusText, { color: getStatusColor(selectedPayout.admin_payment_status) }]}>
                        {getStatusLabel(selectedPayout.admin_payment_status)}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Dates */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>Dates</Text>
                  {selectedPayout.type === 'vehicle' ? (
                    <>
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Début</Text>
                        <Text style={styles.infoValue}>
                          {formatDate(selectedPayout.booking.start_date)}
                        </Text>
                      </View>
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Fin</Text>
                        <Text style={styles.infoValue}>
                          {formatDate(selectedPayout.booking.end_date)}
                        </Text>
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Arrivée</Text>
                        <Text style={styles.infoValue}>
                          {formatDate(selectedPayout.booking.check_in_date)}
                        </Text>
                      </View>
                      <View style={styles.infoRow}>
                        <Text style={styles.infoLabel}>Départ</Text>
                        <Text style={styles.infoValue}>
                          {formatDate(selectedPayout.booking.check_out_date)}
                        </Text>
                      </View>
                    </>
                  )}
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Date prévue de paiement</Text>
                    <Text style={styles.infoValue}>
                      {formatDate(selectedPayout.scheduled_for)}
                    </Text>
                  </View>
                </View>

                {/* Client/Locataire */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>
                    {selectedPayout.type === 'vehicle' ? 'Locataire' : 'Voyageur'}
                  </Text>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Nom</Text>
                    <Text style={styles.infoValue}>
                      {selectedPayout.type === 'vehicle'
                        ? `${selectedPayout.booking.renter_profile?.first_name || ''} ${selectedPayout.booking.renter_profile?.last_name || ''}`.trim()
                        : `${selectedPayout.booking.guest_profile?.first_name || ''} ${selectedPayout.booking.guest_profile?.last_name || ''}`.trim()
                      }
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Email</Text>
                    <Text style={styles.infoValue}>
                      {selectedPayout.type === 'vehicle'
                        ? selectedPayout.booking.renter_profile?.email || 'N/A'
                        : selectedPayout.booking.guest_profile?.email || 'N/A'
                      }
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Téléphone</Text>
                    <Text style={styles.infoValue}>
                      {selectedPayout.type === 'vehicle'
                        ? selectedPayout.booking.renter_profile?.phone || 'N/A'
                        : selectedPayout.booking.guest_profile?.phone || 'N/A'
                      }
                    </Text>
                  </View>
                </View>

                {/* Hôte/Propriétaire */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>
                    {selectedPayout.type === 'property' ? 'Hôte' : selectedPayout.type === 'hotel' ? 'Hôtelier' : 'Propriétaire'}
                  </Text>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Nom</Text>
                    <Text style={styles.infoValue}>
                      {payoutRecipientName(selectedPayout)}
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Email</Text>
                    <Text style={styles.infoValue}>
                      {selectedPayout.type === 'vehicle'
                        ? selectedPayout.booking.owner_profile?.email || 'N/A'
                        : selectedPayout.booking.host_profile?.email || 'N/A'
                      }
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Téléphone</Text>
                    <Text style={styles.infoValue}>
                      {selectedPayout.type === 'vehicle'
                        ? selectedPayout.booking.owner_profile?.phone || 'N/A'
                        : selectedPayout.booking.host_profile?.phone || 'N/A'
                      }
                    </Text>
                  </View>
                </View>

                {/* Détails financiers - Paiement du client */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>Paiement du {selectedPayout.type === 'vehicle' ? 'locataire' : 'voyageur'}</Text>
                  
                  {selectedPayout.type === 'property' ? (
                    <>
                      {(() => {
                        const checkIn = new Date(selectedPayout.booking.check_in_date);
                        const checkOut = new Date(selectedPayout.booking.check_out_date);
                        const nights = Math.ceil((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24));
                        const a = resolveBookingAmounts({
                          booking: selectedPayout.booking,
                          details: frozenDetails?.bookingId === selectedPayout.booking.id ? frozenDetails.details : null,
                          nights,
                          cleaningFee: selectedPayout.booking.properties?.cleaning_fee,
                          taxesPerNight: selectedPayout.booking.properties?.taxes,
                          freeCleaningMinDays: selectedPayout.booking.properties?.free_cleaning_min_days,
                        });
                        const { basePrice, discountAmount, priceAfterDiscount, serviceFee } = a;
                        const pricePerNight = Math.round(basePrice / Math.max(1, nights));
                        const effectiveCleaningFee = a.cleaningFee;
                        const effectiveTaxes = a.taxes;
                        const totalPaid = selectedPayout.booking.total_price;

                        return (
                          <>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Prix par nuit</Text>
                              <Text style={styles.infoValue}>{formatPrice(pricePerNight)}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Nombre de nuits</Text>
                              <Text style={styles.infoValue}>{nights}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Prix de base</Text>
                              <Text style={styles.infoValue}>{formatPrice(basePrice)}</Text>
                            </View>
                            {discountAmount > 0 && (
                              <View style={styles.infoRow}>
                                <Text style={styles.infoLabel}>Réduction</Text>
                                <Text style={[styles.infoValue, styles.discountValue]}>-{formatPrice(discountAmount)}</Text>
                              </View>
                            )}
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Prix après réduction</Text>
                              <Text style={styles.infoValue}>{formatPrice(priceAfterDiscount)}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Frais de ménage</Text>
                              <Text style={styles.infoValue}>{formatPrice(effectiveCleaningFee)}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Taxe de séjour</Text>
                              <Text style={styles.infoValue}>{formatPrice(effectiveTaxes)}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Frais de service</Text>
                              <Text style={styles.infoValue}>{formatPrice(serviceFee)}</Text>
                            </View>
                            <View style={[styles.infoRow, styles.totalRow]}>
                              <Text style={styles.infoLabelTotal}>Total payé</Text>
                              <Text style={styles.infoValueTotal}>{formatPrice(totalPaid)}</Text>
                            </View>
                            {selectedPayout.booking.payment && (
                              <>
                                <View style={styles.infoRow}>
                                  <Text style={styles.infoLabel}>Méthode de paiement</Text>
                                  <Text style={styles.infoValue}>
                                    {selectedPayout.booking.payment.payment_method || 'N/A'}
                                  </Text>
                                </View>
                                {selectedPayout.booking.payment.paid_at && (
                                  <View style={styles.infoRow}>
                                    <Text style={styles.infoLabel}>Date de paiement</Text>
                                    <Text style={styles.infoValue}>
                                      {formatDateTime(selectedPayout.booking.payment.paid_at)}
                                    </Text>
                                  </View>
                                )}
                              </>
                            )}
                          </>
                        );
                      })()}
                    </>
                  ) : selectedPayout.type === 'hotel' ? (
                    <>
                      {(() => {
                        const checkIn = new Date(selectedPayout.booking.check_in_date);
                        const checkOut = new Date(selectedPayout.booking.check_out_date);
                        const nights = Math.max(1, Math.ceil((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24)));
                        const totalPaid = selectedPayout.booking.total_price || 0;

                        return (
                          <>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Nombre de nuits</Text>
                              <Text style={styles.infoValue}>{nights}</Text>
                            </View>
                            <View style={[styles.infoRow, styles.totalRow]}>
                              <Text style={styles.infoLabelTotal}>Total payé</Text>
                              <Text style={styles.infoValueTotal}>{formatPrice(totalPaid)}</Text>
                            </View>
                            {selectedPayout.booking.payment_method && (
                              <View style={styles.infoRow}>
                                <Text style={styles.infoLabel}>Méthode de paiement</Text>
                                <Text style={styles.infoValue}>{selectedPayout.booking.payment_method}</Text>
                              </View>
                            )}
                            {selectedPayout.booking.paid_at && (
                              <View style={styles.infoRow}>
                                <Text style={styles.infoLabel}>Date de paiement</Text>
                                <Text style={styles.infoValue}>{formatDateTime(selectedPayout.booking.paid_at)}</Text>
                              </View>
                            )}
                          </>
                        );
                      })()}
                    </>
                  ) : (
                    <>
                      {(() => {
                        // Utiliser les données stockées en priorité
                        const dailyRate = selectedPayout.booking.daily_rate || 0;
                        const rentalDays = selectedPayout.booking.rental_days || 0;
                        const basePrice = dailyRate * rentalDays;
                        const discountAmount = selectedPayout.booking.discount_amount || 0;
                        const priceAfterDiscount = basePrice - discountAmount;
                        // Utiliser total_price stocké (inclut déjà les frais de service)
                        const totalPaid = selectedPayout.booking.total_price || 0;
                        // Calculer les frais de service à partir du total stocké
                        const serviceFee = totalPaid - priceAfterDiscount;

                        return (
                          <>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Tarif journalier</Text>
                              <Text style={styles.infoValue}>{formatPrice(dailyRate)}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Nombre de jours</Text>
                              <Text style={styles.infoValue}>{rentalDays}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Prix de base</Text>
                              <Text style={styles.infoValue}>{formatPrice(basePrice)}</Text>
                            </View>
                            {discountAmount > 0 && (
                              <View style={styles.infoRow}>
                                <Text style={styles.infoLabel}>Réduction</Text>
                                <Text style={[styles.infoValue, styles.discountValue]}>-{formatPrice(discountAmount)}</Text>
                              </View>
                            )}
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Prix après réduction</Text>
                              <Text style={styles.infoValue}>{formatPrice(priceAfterDiscount)}</Text>
                            </View>
                            <View style={styles.infoRow}>
                              <Text style={styles.infoLabel}>Frais de service</Text>
                              <Text style={styles.infoValue}>{formatPrice(serviceFee)}</Text>
                            </View>
                            <View style={[styles.infoRow, styles.totalRow]}>
                              <Text style={styles.infoLabelTotal}>Total payé</Text>
                              <Text style={styles.infoValueTotal}>{formatPrice(totalPaid)}</Text>
                            </View>
                          </>
                        );
                      })()}
                    </>
                  )}
                </View>

                {/* Gain AkwaHome */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>Gain AkwaHome</Text>
                  
                  <View style={[styles.revenueDetailsModal, { backgroundColor: '#fef3c7', borderColor: '#f59e0b', borderWidth: 2 }]}>
                    <View style={styles.revenueRow}>
                      <Text style={styles.revenueLabel}>Commission AkwaHome</Text>
                      <Text style={[styles.revenueAmount, { color: '#f59e0b', fontWeight: 'bold' }]}>
                        {formatPrice(selectedPayout.commission_amount)}
                      </Text>
                    </View>
                    <View style={styles.revenueRow}>
                      <Text style={styles.revenueLabel}>Taux de commission</Text>
                      <Text style={styles.revenueAmount}>
                        {(((selectedPayout as any).commission_rate || 0) * 100).toFixed(2)}%
                      </Text>
                    </View>
                    <View style={[styles.revenueRow, styles.revenueRowTotal]}>
                      <Text style={[styles.revenueLabelTotal, { color: '#92400e' }]}>
                        Gain net AkwaHome
                      </Text>
                      <Text style={[styles.revenueAmountTotal, { color: '#f59e0b' }]}>
                        {formatPrice(selectedPayout.commission_amount)}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Détails financiers - Montant à verser */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>
                    Montant à verser à {selectedPayout.type === 'property' ? "l'hôte" : selectedPayout.type === 'hotel' ? "l'hôtelier" : 'le propriétaire'}
                  </Text>
                  
                  <View style={styles.revenueDetailsModal}>
                    <View style={styles.revenueRow}>
                      <Text style={styles.revenueLabel}>Montant total payé</Text>
                      <Text style={styles.revenueAmount}>
                        {formatPrice(selectedPayout.total_amount)}
                      </Text>
                    </View>
                    <View style={styles.revenueRow}>
                      <Text style={styles.revenueLabel}>Commission AkwaHome</Text>
                      <Text style={styles.revenueAmount}>
                        {formatPrice(selectedPayout.commission_amount)}
                      </Text>
                    </View>
                    <View style={styles.revenueRow}>
                      <Text style={styles.revenueLabel}>Montant brut (hôte / propriétaire)</Text>
                      <Text style={styles.revenueAmount}>
                        {formatPrice(payoutGrossAmount(selectedPayout))}
                      </Text>
                    </View>
                    {(selectedPayout.penalty_pending_total ?? 0) > 0 && (
                      <View style={styles.revenueRow}>
                        <Text style={[styles.revenueLabel, { color: '#b45309' }]}>
                          Pénalité à déduire (statut « en attente »)
                        </Text>
                        <Text style={[styles.revenueAmount, { color: '#b45309' }]}>
                          −{formatPrice(selectedPayout.penalty_pending_total ?? 0)}
                        </Text>
                      </View>
                    )}
                    <View style={[styles.revenueRow, styles.revenueRowTotal]}>
                      <Text style={styles.revenueLabelTotal}>
                        Montant net à verser
                      </Text>
                      <Text style={styles.revenueAmountTotal}>
                        {formatPrice(getNetHostAmountAfterPenalty(selectedPayout))}
                      </Text>
                    </View>
                    {/* Afficher aussi host_net_amount si disponible pour vérification */}
                    {selectedPayout.booking.host_net_amount && (
                      <View style={styles.revenueRow}>
                        <Text style={styles.revenueLabel}>Montant net (depuis booking)</Text>
                        <Text style={styles.revenueAmount}>
                          {formatPrice(selectedPayout.booking.host_net_amount)}
                        </Text>
                      </View>
                    )}
                    {!!selectedPayout.booking.cash_due_amount && (
                      <View style={styles.revenueRow}>
                        <Text style={styles.revenueLabel}>Dont reçu en espèces du client</Text>
                        <Text style={styles.revenueAmount}>
                          {formatPrice(selectedPayout.booking.cash_due_amount)}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>

                {/* Remboursements */}
                <View style={styles.modalSection}>
                  <Text style={styles.sectionTitle}>Remboursements</Text>
                  {(() => {
                    const refundInfo = calculateRefundInfo(selectedPayout);
                    return (
                      <View style={styles.refundInfoBox}>
                        <Ionicons 
                          name={refundInfo.shouldAkwaHomeRefund ? 'information-circle-outline' : 'checkmark-circle-outline'} 
                          size={24} 
                          color={refundInfo.shouldAkwaHomeRefund ? '#f59e0b' : '#10b981'} 
                        />
                        <Text style={styles.refundInfoText}>
                          {refundInfo.shouldAkwaHomeRefund
                            ? "Si un remboursement est nécessaire, c'est AkwaHome qui doit rembourser car l'argent n'a pas encore été versé."
                            : "Si un remboursement est nécessaire, c'est l'hôte/propriétaire qui doit rembourser car l'argent a déjà été versé."
                          }
                        </Text>
                      </View>
                    );
                  })()}
                </View>

                {/* Actions */}
                <View style={styles.actionsContainer}>
                  {showMarkAsPaidStep ? (
                    <>
                      <Text style={styles.paymentMethodStepTitle}>Moyen de paiement utilisé pour le virement</Text>
                      <ScrollView style={styles.paymentMethodInlineList} horizontal showsHorizontalScrollIndicator={false}>
                        {ADMIN_PAYMENT_METHODS.map((method) => (
                          <TouchableOpacity
                            key={method.value}
                            style={[
                              styles.paymentMethodInlineOption,
                              selectedAdminPaymentMethod === method.value && styles.paymentMethodInlineOptionSelected,
                            ]}
                            onPress={() => setSelectedAdminPaymentMethod(method.value)}
                          >
                            <Ionicons
                              name={method.icon as any}
                              size={20}
                              color={selectedAdminPaymentMethod === method.value ? '#fff' : '#666'}
                            />
                            <Text
                              style={[
                                styles.paymentMethodInlineText,
                                selectedAdminPaymentMethod === method.value && styles.paymentMethodInlineTextSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {method.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>

                      {/* Formulaires de détails selon la méthode - comme résidence meublée */}
                      {selectedAdminPaymentMethod === 'bank_transfer' && (
                        <View style={styles.adminPaymentFormSection}>
                          <Text style={styles.adminPaymentFormLabel}>Référence du virement *</Text>
                          <TextInput
                            style={styles.adminPaymentInput}
                            placeholder="Ex: VIR20250222-001"
                            value={adminPaymentInfo.bankReference}
                            onChangeText={(v) => setAdminPaymentInfo(prev => ({ ...prev, bankReference: v }))}
                            placeholderTextColor="#9ca3af"
                          />
                          <Text style={[styles.adminPaymentFormLabel, { marginTop: 12 }]}>Nom de la banque (optionnel)</Text>
                          <TextInput
                            style={styles.adminPaymentInput}
                            placeholder="Ex: BICICI, SGBCI..."
                            value={adminPaymentInfo.bankName}
                            onChangeText={(v) => setAdminPaymentInfo(prev => ({ ...prev, bankName: v }))}
                            placeholderTextColor="#9ca3af"
                          />
                        </View>
                      )}
                      {selectedAdminPaymentMethod === 'wave' && (
                        <View style={styles.adminPaymentFormSection}>
                          <Text style={styles.adminPaymentFormLabel}>Numéro auquel le paiement a été envoyé *</Text>
                          <TextInput
                            style={styles.adminPaymentInput}
                            placeholder="+225 07 12 34 56 78"
                            value={adminPaymentInfo.phoneNumber}
                            onChangeText={(v) => {
                              let formatted = v.replace(/\D/g, '');
                              if (formatted.startsWith('225')) formatted = '+' + formatted;
                              else if (formatted.startsWith('07') || formatted.startsWith('05')) formatted = '+225 ' + formatted;
                              setAdminPaymentInfo(prev => ({ ...prev, phoneNumber: formatted }));
                            }}
                            keyboardType="phone-pad"
                            placeholderTextColor="#9ca3af"
                          />
                          <Text style={[styles.adminPaymentFormLabel, { marginTop: 12 }]}>Référence transaction (optionnel)</Text>
                          <TextInput
                            style={styles.adminPaymentInput}
                            placeholder="Ex: TXN123456789"
                            value={adminPaymentInfo.transactionRef}
                            onChangeText={(v) => setAdminPaymentInfo(prev => ({ ...prev, transactionRef: v }))}
                            placeholderTextColor="#9ca3af"
                          />
                        </View>
                      )}
                      {selectedAdminPaymentMethod === 'cash' && (
                        <View style={styles.adminPaymentFormSection}>
                          <Text style={styles.adminPaymentFormLabel}>Note (reçu, date, lieu...) *</Text>
                          <TextInput
                            style={[styles.adminPaymentInput, styles.adminPaymentTextArea]}
                            placeholder="Ex: Reçu le 22/02/2025, remis en main propre"
                            value={adminPaymentInfo.note}
                            onChangeText={(v) => setAdminPaymentInfo(prev => ({ ...prev, note: v }))}
                            multiline
                            numberOfLines={3}
                            textAlignVertical="top"
                            placeholderTextColor="#9ca3af"
                          />
                        </View>
                      )}
                      {selectedAdminPaymentMethod === 'other' && (
                        <View style={styles.adminPaymentFormSection}>
                          <Text style={styles.adminPaymentFormLabel}>Détails du paiement *</Text>
                          <TextInput
                            style={[styles.adminPaymentInput, styles.adminPaymentTextArea]}
                            placeholder="Précisez le moyen et les détails..."
                            value={adminPaymentInfo.otherDetails}
                            onChangeText={(v) => setAdminPaymentInfo(prev => ({ ...prev, otherDetails: v }))}
                            multiline
                            numberOfLines={3}
                            textAlignVertical="top"
                            placeholderTextColor="#9ca3af"
                          />
                        </View>
                      )}

                      <View style={styles.paymentMethodInlineActions}>
                        <TouchableOpacity
                          style={styles.paymentMethodCancelButton}
                          onPress={() => {
                            setShowMarkAsPaidStep(false);
                            setAdminPaymentInfo({ bankReference: '', bankName: '', phoneNumber: '', transactionRef: '', note: '', otherDetails: '' });
                          }}
                        >
                          <Text style={styles.paymentMethodCancelText}>Annuler</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.paymentMethodConfirmButton, processingPayment && styles.submitButtonDisabled]}
                          onPress={handleConfirmMarkAsPaid}
                          disabled={processingPayment}
                        >
                          {processingPayment ? (
                            <ActivityIndicator color="#fff" size="small" />
                          ) : (
                            <>
                              <Ionicons name="checkmark-circle" size={20} color="#fff" />
                              <Text style={styles.paymentMethodConfirmText}>Confirmer</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      </View>
                    </>
                  ) : (
                    <>
                      <TouchableOpacity
                        style={styles.sendInvoiceButton}
                        onPress={() => handleSendAkwaHomeInvoice(selectedPayout)}
                        disabled={processingPayment}
                      >
                        <Ionicons name="mail-outline" size={20} color="#fff" />
                        <Text style={styles.sendInvoiceText}>Envoyer facture gain AkwaHome</Text>
                      </TouchableOpacity>
                      {selectedPayout.admin_payment_status === 'pending' && isEligibleForPayment(selectedPayout) && (
                        <TouchableOpacity
                          style={styles.markAsPaidButton}
                          onPress={() => handleMarkAsPaid(selectedPayout)}
                          disabled={processingPayment}
                        >
                          {processingPayment ? (
                            <ActivityIndicator color="#fff" />
                          ) : (
                            <>
                              <Ionicons name="checkmark-circle" size={20} color="#fff" />
                              <Text style={styles.markAsPaidText}>Marquer comme payé</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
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
    padding: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  refreshButton: {
    padding: 4,
  },
  content: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statsContainer: {
    padding: 16,
    flexDirection: 'row',
    gap: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#fff',
    padding: 20,
    borderRadius: 16,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  statCardPending: {
    backgroundColor: '#fef3c7',
    borderWidth: 2,
    borderColor: '#f59e0b',
  },
  statCardPaid: {
    backgroundColor: '#d1fae5',
    borderWidth: 2,
    borderColor: '#10b981',
  },
  statValue: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 8,
  },
  statLabel: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
    textAlign: 'center',
    fontWeight: '600',
  },
  statAmount: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#f59e0b',
    marginTop: 4,
  },
  filtersContainer: {
    padding: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  filterSectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
    marginTop: 12,
  },
  filterScroll: {
    marginBottom: 8,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f8f9fa',
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  filterButtonActive: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  filterText: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  filterTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 20,
    marginBottom: 15,
    paddingHorizontal: 16,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    minHeight: 300,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#999',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#ccc',
    marginTop: 8,
    textAlign: 'center',
  },
  payoutCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  payoutHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  payoutTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  payoutTitleText: {
    flex: 1,
    marginLeft: 8,
  },
  payoutTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  payoutType: {
    fontSize: 12,
    color: '#999',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  payoutDetails: {
    gap: 8,
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailText: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  amountText: {
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  viewDetailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  viewDetailsText: {
    fontSize: 14,
    color: '#2E7D32',
    fontWeight: '600',
    marginRight: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  modalBody: {
    padding: 16,
  },
  modalSection: {
    marginBottom: 24,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  infoLabel: {
    fontSize: 14,
    color: '#666',
    flex: 1,
  },
  infoValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
    flex: 1,
    textAlign: 'right',
  },
  infoValueContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    justifyContent: 'flex-end',
  },
  discountValue: {
    color: '#ef4444',
  },
  totalRow: {
    borderTopWidth: 2,
    borderTopColor: '#2E7D32',
    marginTop: 8,
    paddingTop: 12,
  },
  infoLabelTotal: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  infoValueTotal: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  revenueDetailsModal: {
    backgroundColor: '#f8f9fa',
    padding: 16,
    borderRadius: 12,
    marginTop: 8,
  },
  revenueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  revenueRowTotal: {
    borderTopWidth: 2,
    borderTopColor: '#2E7D32',
    marginTop: 8,
    paddingTop: 12,
  },
  revenueLabel: {
    fontSize: 14,
    color: '#666',
  },
  revenueAmount: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  revenueLabelTotal: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  revenueAmountTotal: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2E7D32',
  },
  refundInfoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#fef3c7',
    padding: 12,
    borderRadius: 8,
    gap: 8,
  },
  refundInfoText: {
    flex: 1,
    fontSize: 13,
    color: '#92400e',
    lineHeight: 18,
  },
  actionsContainer: {
    gap: 12,
    marginTop: 16,
  },
  sendInvoiceButton: {
    backgroundColor: '#f59e0b',
    padding: 16,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sendInvoiceText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  markAsPaidButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2E7D32',
    padding: 16,
    borderRadius: 12,
    gap: 8,
  },
  markAsPaidText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  paymentMethodStepTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  paymentMethodInlineList: {
    marginBottom: 16,
  },
  paymentMethodInlineOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: '#f1f5f9',
    marginRight: 8,
    borderWidth: 2,
    borderColor: 'transparent',
    gap: 6,
  },
  paymentMethodInlineOptionSelected: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  paymentMethodInlineText: {
    fontSize: 13,
    color: '#666',
    fontWeight: '500',
  },
  paymentMethodInlineTextSelected: {
    color: '#fff',
    fontWeight: '600',
  },
  adminPaymentFormSection: {
    marginTop: 16,
    padding: 16,
    backgroundColor: '#f8f9fa',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  adminPaymentFormLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  adminPaymentInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: '#333',
  },
  adminPaymentTextArea: {
    minHeight: 80,
  },
  paymentMethodInlineActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  paymentMethodCancelButton: {
    flex: 1,
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  paymentMethodCancelText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#666',
  },
  paymentMethodConfirmButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#2E7D32',
    gap: 8,
  },
  paymentMethodConfirmText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
});

export default AdminPayoutsScreen;

