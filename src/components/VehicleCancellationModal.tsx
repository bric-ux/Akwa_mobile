import { useCashDue } from '../hooks/useCashDue';
import { depositState } from '../lib/depositPlan';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Linking,
  AppState,
  AppStateStatus,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VehicleBooking } from '../types';
import { useVehicleBookings } from '../hooks/useVehicleBookings';
import { useAuth } from '../services/AuthContext';
import { supabase } from '../services/supabase';
import { notifyAdminsBookingChange } from '../services/notifyAdminsBookingPush';
import { useBookingCancellation, CancellationInfo } from '../hooks/useBookingCancellation';
import { useCurrency } from '../hooks/useCurrency';
import { createCheckoutSession, checkPaymentStatus } from '../services/cardPaymentService';
import { createWaveCheckoutSession, openWavePayment } from '../services/wavePaymentService';
import { calculateHostCommission } from '../hooks/usePricing';
import { getTravelerServiceFeeTtcMultiplier } from '../lib/commissions';
import { getAmountInXOF } from '../utils/amountUtils';
import { ownerHasReceivedRenterCashVehicle } from '../utils/cancellationPolicy';

const BreakdownSection: React.FC<{
  title: string;
  rows: { label: string; value: string | number }[];
  rule?: string;
}> = ({ title, rows, rule }) => (
  <View style={breakdownStyles.section}>
    <Text style={breakdownStyles.title}>{title}</Text>
    <View style={breakdownStyles.content}>
      {rows.map((r, i) => (
        <View key={i} style={breakdownStyles.row}>
          <Text style={breakdownStyles.label}>{r.label}</Text>
          <Text style={breakdownStyles.value}>{r.value}</Text>
        </View>
      ))}
      {rule && (
        <View style={breakdownStyles.ruleRow}>
          <Text style={breakdownStyles.ruleText}>{rule}</Text>
        </View>
      )}
    </View>
  </View>
);

const breakdownStyles = StyleSheet.create({
  section: {
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 10,
    padding: 15,
    marginBottom: 15,
  },
  title: { fontSize: 14, fontWeight: '600', color: '#333', marginBottom: 12 },
  content: { gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  label: { fontSize: 13, color: '#666', flex: 1 },
  value: { fontSize: 13, fontWeight: '500', color: '#333' },
  ruleRow: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#e0e0e0' },
  ruleText: { fontSize: 12, color: '#555', fontStyle: 'italic' },
});

interface VehicleCancellationModalProps {
  visible: boolean;
  onClose: () => void;
  booking: VehicleBooking | null;
  isOwner: boolean;
  onCancelled: () => void;
}

const STRIPE_PENDING_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes

const getPolicyLabel = (policy: string | null) => {
  switch (policy) {
    case 'flexible': return 'Flexible';
    case 'moderate': return 'Modérée';
    case 'strict': return 'Stricte';
    case 'non_refundable': return 'Non remboursable';
    default: return 'Flexible';
  }
};

const cancellationReasons = [
  { value: 'change_plans', label: 'Changement de plans' },
  { value: 'vehicle_unavailable', label: 'Véhicule non disponible' },
  { value: 'maintenance', label: 'Maintenance du véhicule' },
  { value: 'emergency', label: 'Urgence' },
  { value: 'found_alternative', label: "J'ai trouvé une alternative" },
  { value: 'financial_reasons', label: 'Raisons financières' },
  { value: 'family_emergency', label: 'Urgence familiale' },
  { value: 'other', label: 'Autre raison' },
];

const VehicleCancellationModal: React.FC<VehicleCancellationModalProps> = ({
  visible,
  onClose,
  booking,
  isOwner,
  onCancelled,
}) => {
  const { user } = useAuth();
  const { updateBookingStatus } = useVehicleBookings();
  const { calculateCancellationInfoForVehicle, calculateVehicleOwnerCancellationPenalty } = useBookingCancellation();
  const [selectedReason, setSelectedReason] = useState<string>('');
  const [reason, setReason] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [guestCancellationInfo, setGuestCancellationInfo] = useState<CancellationInfo | null>(null);
  const [loadingGuestCancellation, setLoadingGuestCancellation] = useState(false);
  /** Si pénalité > 0 : true = régler la pénalité maintenant (carte/Wave) ; false = pénalité déduite plus tard. Le remboursement se règle dans l'onglet Remboursements. */
  const [includePenaltyInPayment, setIncludePenaltyInPayment] = useState(true);
  const [stripeCheckoutOpened, setStripeCheckoutOpened] = useState(false);
  const [waveCheckoutOpened, setWaveCheckoutOpened] = useState(false);
  const [pendingPenaltyId, setPendingPenaltyId] = useState<string | null>(null);
  const [pendingStripeSessionId, setPendingStripeSessionId] = useState<string | null>(null);
  const [pendingWaveCheckoutToken, setPendingWaveCheckoutToken] = useState<string | null>(null);
  const [pendingStripeStartedAt, setPendingStripeStartedAt] = useState<number | null>(null);
  const [penaltyPaymentMethod, setPenaltyPaymentMethod] = useState<'card' | 'wave'>('card');
  const [stripeTimeLeftSec, setStripeTimeLeftSec] = useState(0);
  const [lastPaymentStatus, setLastPaymentStatus] = useState<string | null>(null);
  const [checkingPenaltyStatus, setCheckingPenaltyStatus] = useState(false);
  /** Pour espèces/virement (propriétaire) : true si commission plateforme payée, false sinon, null si pas chargé */
  const [commissionPaidForCashBooking, setCommissionPaidForCashBooking] = useState<boolean | null>(null);
  const [ownerCashCommissionAmount, setOwnerCashCommissionAmount] = useState(0);
  /** Pour espèces/virement (locataire) : commission déjà payée par le propriétaire → déduite du remboursement affiché */
  const [renterCashCommission, setRenterCashCommission] = useState<{
    loaded: boolean;
    paid: boolean;
    amountDue: number;
  }>({ loaded: false, paid: false, amountDue: 0 });
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const pendingCancellationReasonRef = useRef<string | null>(null);
  const verifyPenaltyPaymentNowRef = useRef<() => Promise<void>>(async () => {});
  const { currency, rates, formatPrice } = useCurrency();

  // Valeurs dérivées (avec garde pour booking null — tous les hooks doivent être appelés avant tout return)
  const rentalDays = booking?.rental_days ?? 0;
  const rentalHours = booking?.rental_hours ?? 0;
  const daysPrice = (booking?.daily_rate ?? 0) * rentalDays;
  const hoursPrice =
    rentalHours > 0 && booking?.vehicle?.hourly_rental_enabled && booking?.vehicle?.price_per_hour
      ? rentalHours * (booking.vehicle.price_per_hour ?? 0)
      : 0;
  const basePrice = daysPrice + hoursPrice;
  const totalPrice = booking?.total_price ?? basePrice;

  // Charger les infos d'annulation pour le locataire (mêmes règles que résidence meublée)
  useEffect(() => {
    if (!visible || !booking || isOwner) {
      setGuestCancellationInfo(null);
      return;
    }
    let cancelled = false;
    setLoadingGuestCancellation(true);
    setGuestCancellationInfo(null);
    const policy = (booking.vehicle as any)?.cancellation_policy ?? (booking as any).cancellation_policy ?? 'flexible';
    calculateCancellationInfoForVehicle(
      booking.start_date,
      booking.end_date,
      totalPrice,
      basePrice,
      Math.max(1, rentalDays),
      policy,
      booking.status
    ).then((info) => {
      if (!cancelled) setGuestCancellationInfo(info ?? null);
    }).finally(() => {
      if (!cancelled) setLoadingGuestCancellation(false);
    });
    return () => { cancelled = true; };
  }, [visible, booking?.id, isOwner, totalPrice, basePrice, rentalDays, booking?.status, booking?.start_date, booking?.end_date, calculateCancellationInfoForVehicle]);

  // Pour espèces/virement (propriétaire) : vérifier si la commission plateforme est payée
  useEffect(() => {
    const paymentMethod = (booking as any)?.payment_method;
    const isCash = paymentMethod !== 'card' && paymentMethod !== 'wave';
    if (!visible || !booking || !isOwner || !isCash) {
      setCommissionPaidForCashBooking(null);
      setOwnerCashCommissionAmount(0);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('platform_commission_due')
        .select('status, amount_due')
        .eq('booking_id', booking.id)
        .eq('booking_type', 'vehicle')
        .maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        setCommissionPaidForCashBooking(false);
        setOwnerCashCommissionAmount(0);
        return;
      }
      const paid = data.status === 'paid';
      setCommissionPaidForCashBooking(paid);
      setOwnerCashCommissionAmount(paid ? Math.round(Number(data.amount_due || 0)) : 0);
    })();
    return () => { cancelled = true; };
  }, [visible, booking?.id, isOwner, (booking as any)?.payment_method]);

  useEffect(() => {
    const paymentMethod = (booking as any)?.payment_method;
    const isOffPlatform = paymentMethod && paymentMethod !== 'card' && paymentMethod !== 'wave';
    if (!visible || !booking || isOwner || !isOffPlatform || booking.status === 'pending') {
      setRenterCashCommission({ loaded: true, paid: false, amountDue: 0 });
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('platform_commission_due')
        .select('status, amount_due')
        .eq('booking_id', booking.id)
        .eq('booking_type', 'vehicle')
        .maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        setRenterCashCommission({ loaded: true, paid: false, amountDue: 0 });
        return;
      }
      setRenterCashCommission({
        loaded: true,
        paid: data.status === 'paid',
        amountDue: Math.round(Number(data.amount_due || 0)),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, booking?.id, isOwner, (booking as any)?.payment_method, booking?.status]);

  const cancellationPolicy = (booking?.vehicle as any)?.cancellation_policy ?? (booking as any)?.cancellation_policy ?? 'flexible';
  /** Le locataire a payé via la plateforme (CB, Wave) → l'argent est passé par AkwaHome. Sinon (cash, virement) → le propriétaire a reçu directement. */
  const paidOnline = (booking as any)?.payment_method === 'card' || (booking as any)?.payment_method === 'wave';
  const cashDue = useCashDue('vehicle', booking?.id, visible);
  /** Acompte de 20 % : véhicule remis, le propriétaire a le reste en espèces et rembourse directement. */
  const deposit = depositState(cashDue, booking?.start_datetime || booking?.start_date, booking?.status);
  const renterPaidViaPlatform = paidOnline && !deposit.refundByHost;
  /** Le propriétaire reçoit l'argent 48h après le début de la location (pour paiement CB/Wave). Si pas encore perçu, c'est AkwaHome qui rembourse. */
  const ownerHasReceivedMoney = booking?.start_date
    ? new Date(booking.start_date).getTime() + 48 * 60 * 60 * 1000 <= Date.now()
    : false;
  /** Espèces/virement : paiement au propriétaire à la remise du véhicule (début de location). */
  const ownerReceivedCashAtHandover = deposit.refundByHost
    ? true
    : booking?.start_date
    ? ownerHasReceivedRenterCashVehicle({
        start_date: booking.start_date,
        start_datetime: booking.start_datetime,
        payment_method: (booking as any)?.payment_method,
      })
    : false;

  /** Montant net perçu par le propriétaire = base pour pénalité et remboursement. CB/Wave: host_net_amount. Espèces: si commission payée → host_net_amount, sinon total. */
  const ownerNetAmount = (() => {
    if (!booking) return 0;
    if (paidOnline) {
      const stored = (booking as any)?.host_net_amount;
      if (stored != null) return stored;
      const tp = booking?.total_price ?? 0;
      if (tp <= 0) return 0;
      const vMult = getTravelerServiceFeeTtcMultiplier('vehicle');
      const basePriceWithDriver = Math.round(tp / vMult);
      return basePriceWithDriver - calculateHostCommission(basePriceWithDriver, 'vehicle').hostCommission;
    }
    // Espèces/virement : si commission payée → host_net_amount (net)
    if (commissionPaidForCashBooking === true) {
      const stored = (booking as any)?.host_net_amount;
      if (stored != null && stored > 0) return stored;
      const tp = booking?.total_price ?? 0;
      if (tp <= 0) return 0;
      const vMultCash = getTravelerServiceFeeTtcMultiplier('vehicle');
      const basePriceWithDriver = Math.round(tp / vMultCash);
      return basePriceWithDriver - calculateHostCommission(basePriceWithDriver, 'vehicle').hostCommission;
    }
    return booking?.total_price ?? 0;
  })();

  // Résultat avec pénalité calculée sur le montant NET du propriétaire
  const ownerResult =
    booking && isOwner
      ? calculateVehicleOwnerCancellationPenalty(
          booking.start_date,
          booking.end_date,
          totalPrice,
          basePrice,
          Math.max(1, rentalDays),
          booking.status,
          ownerNetAmount
        )
      : null;

  const policyGuestRefund = guestCancellationInfo?.refundAmount ?? 0;
  const renterCommissionDeduction =
    !isOwner &&
    renterCashCommission.loaded &&
    renterCashCommission.paid &&
    booking?.status !== 'pending'
      ? renterCashCommission.amountDue
      : 0;
  const guestRefundAfterCommission = !isOwner
    ? Math.max(0, policyGuestRefund - renterCommissionDeduction)
    : 0;

  /** Espèces/virement : pas de remise d’argent avant la remise du véhicule → aucun remboursement à traiter. */
  const cashNoHandoverYet =
    !renterPaidViaPlatform &&
    booking?.status !== 'pending' &&
    !ownerReceivedCashAtHandover;

  const rawRefundToGuest = isOwner ? (ownerResult?.refundAmount ?? 0) : guestRefundAfterCommission;
  const refundAmount = cashNoHandoverYet ? 0 : Math.max(0, rawRefundToGuest - deposit.unpaidCash);

  const penalty = isOwner
    ? (ownerResult?.penalty ?? 0)
    : cashNoHandoverYet
      ? 0
      : Math.max(0, (booking?.total_price ?? 0) - deposit.unpaidCash - refundAmount);
  /** Le propriétaire doit payer le remboursement : seulement si paiement plateforme ET propriétaire a déjà perçu (48h passées). */
  const mustPayRefundViaStripe = isOwner && renterPaidViaPlatform && ownerHasReceivedMoney && refundAmount > 0;

  const totalPriceForOwner = booking?.total_price ?? 1;
  const amountToReverse = totalPriceForOwner > 0 ? Math.round((refundAmount / totalPriceForOwner) * ownerNetAmount) : 0;
  const pc = (booking as any)?.payment_currency;
  const er = (booking as any)?.exchange_rate;
  const amountToReverseXOF = getAmountInXOF(amountToReverse, pc, er);

  const penaltyDescription = isOwner
    ? (ownerResult?.description ?? '')
    : loadingGuestCancellation
      ? 'Chargement des conditions d\'annulation...'
      : guestCancellationInfo && !guestCancellationInfo.canCancel
        ? 'Cette réservation est non remboursable. Aucun remboursement ne sera effectué.'
        : guestCancellationInfo
          ? (booking?.status === 'pending'
              ? 'Demande en attente. Aucun paiement effectué.'
              : `Politique d'annulation : ${getPolicyLabel(cancellationPolicy)}. Montant à rembourser : ${formatPrice(refundAmount)}.`)
          : '';

  const canConfirmCancellation = isOwner || !guestCancellationInfo || guestCancellationInfo.canCancel;

  const resetPendingStripeState = useCallback(() => {
    setStripeCheckoutOpened(false);
    setWaveCheckoutOpened(false);
    setPendingPenaltyId(null);
    setPendingStripeSessionId(null);
    setPendingWaveCheckoutToken(null);
    setPendingStripeStartedAt(null);
    setStripeTimeLeftSec(0);
    setLastPaymentStatus(null);
    setCheckingPenaltyStatus(false);
  }, []);

  const checkPenaltyPaymentStatus = useCallback(async (penaltyId: string, sessionId?: string | null, waveToken?: string | null) => {
    try {
      const result = await checkPaymentStatus({
        payment_type: 'penalty',
        penalty_tracking_id: penaltyId,
        stripe_session_id: sessionId ?? undefined,
        checkout_token: waveToken ?? undefined,
        wave: !!waveToken,
      });
      setLastPaymentStatus(result.payment_status ?? 'pending');
      return result.is_confirmed ?? false;
    } catch {
      return false;
    }
  }, []);

  const applyVehicleCancellationAfterPayment = useCallback(async (
    bookingId: string,
    fullReason: string,
    opts?: { penaltyTrackingId?: string; hostRefundAmountXOF?: number }
  ) => {
    if (!user) return false;
    const { data: bookingData, error: fetchErr } = await supabase
      .from('vehicle_bookings')
      .select(`
        *,
        vehicle:vehicles(brand, model, owner_id),
        renter:profiles!vehicle_bookings_renter_id_fkey(first_name, last_name, email)
      `)
      .eq('id', bookingId)
      .single();
    if (fetchErr || !bookingData) return false;
    const { error: updateError } = await supabase
      .from('vehicle_bookings')
      .update({
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
        cancelled_by: user.id,
        cancellation_reason: `[Annulé par le propriétaire] ${fullReason}`,
        cancellation_penalty: penalty,
      })
      .eq('id', bookingId);
    if (updateError) return false;
    notifyAdminsBookingChange({
      bookingId,
      bookingType: 'vehicle',
      event: 'cancelled',
      listingTitle: [bookingData?.vehicle?.brand, bookingData?.vehicle?.model].filter(Boolean).join(' '),
    });
    if (opts?.hostRefundAmountXOF != null && opts.hostRefundAmountXOF > 0 && bookingData?.vehicle?.owner_id) {
      try {
        await supabase.from('host_refund_due').insert({
          host_id: bookingData.vehicle.owner_id,
          booking_type: 'vehicle',
          booking_id: bookingId,
          amount_due: Math.round(opts.hostRefundAmountXOF),
          status: 'pending',
          penalty_tracking_id: opts.penaltyTrackingId || null,
        });
      } catch (e) {
        console.error('Erreur création host_refund_due:', e);
      }
    }
    const vehicleTitle = bookingData?.vehicle ? `${bookingData.vehicle.brand || ''} ${bookingData.vehicle.model || ''}`.trim() : 'Véhicule';
    const startDate = bookingData.start_date;
    const endDate = bookingData.end_date;
    const startDateTime = bookingData.start_datetime || null;
    const endDateTime = bookingData.end_datetime || null;
    const renterEmail = bookingData?.renter?.email || user?.email;
    const invokeSendEmail = async (body: { type: string; to: string; data: Record<string, unknown> }) => {
      const { data: res, error } = await supabase.functions.invoke('send-email', { body });
      if (error || res?.error) return false;
      return true;
    };
    if (renterEmail) {
      await invokeSendEmail({
        type: 'vehicle_booking_cancelled_by_owner',
        to: renterEmail,
        data: {
          renterName: bookingData?.renter?.first_name || 'Cher client',
          vehicleTitle,
          startDate,
          endDate,
          startDateTime,
          endDateTime,
          reason: fullReason,
          refundAmount,
        },
      });
    }
    await invokeSendEmail({
      type: 'vehicle_booking_cancelled_admin',
      to: 'contact@akwahome.com',
      data: {
        bookingId,
        vehicleTitle,
        cancelledBy: 'propriétaire',
        renterName: bookingData?.renter ? `${bookingData.renter.first_name || ''} ${bookingData.renter.last_name || ''}`.trim() : 'N/A',
        startDate,
        endDate,
        startDateTime,
        endDateTime,
        reason: fullReason,
        penaltyAmount: penalty,
        totalPrice: bookingData.total_price,
      },
    });
    return true;
  }, [user, penalty, refundAmount]);

  const verifyPenaltyPaymentNow = useCallback(async () => {
    if (!pendingPenaltyId || !booking) return;
    setCheckingPenaltyStatus(true);
    const paid = await checkPenaltyPaymentStatus(pendingPenaltyId, pendingStripeSessionId, pendingWaveCheckoutToken);
    setCheckingPenaltyStatus(false);
    if (paid) {
      const reasonToUse = pendingCancellationReasonRef.current || 'Annulation';
      const hostRefundOpts = mustPayRefundViaStripe && amountToReverse > 0
        ? { penaltyTrackingId: pendingPenaltyId ?? undefined, hostRefundAmountXOF: amountToReverseXOF }
        : undefined;
      const ok = await applyVehicleCancellationAfterPayment(booking.id, reasonToUse, hostRefundOpts);
      resetPendingStripeState();
      pendingCancellationReasonRef.current = null;
      if (ok) {
        onCancelled();
        onClose();
        setSelectedReason('');
        setReason('');
        setIncludePenaltyInPayment(true);
        Alert.alert('Succès', 'La réservation a été annulée et le paiement a été effectué.');
      } else {
        Alert.alert('Erreur', 'Paiement reçu mais l\'annulation n\'a pas pu être enregistrée. Contactez le support.');
      }
    }
  }, [booking, pendingPenaltyId, pendingStripeSessionId, pendingWaveCheckoutToken, mustPayRefundViaStripe, amountToReverse, amountToReverseXOF, checkPenaltyPaymentStatus, applyVehicleCancellationAfterPayment, resetPendingStripeState, onCancelled, onClose]);

  verifyPenaltyPaymentNowRef.current = verifyPenaltyPaymentNow;

  useEffect(() => {
    if (!visible) {
      resetPendingStripeState();
      pendingCancellationReasonRef.current = null;
    }
  }, [visible, resetPendingStripeState]);

  useEffect(() => {
    if (!visible || (!stripeCheckoutOpened && !waveCheckoutOpened) || !pendingPenaltyId || !booking) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      const paid = await checkPenaltyPaymentStatus(pendingPenaltyId, pendingStripeSessionId, pendingWaveCheckoutToken);
      if (cancelled) return;
      if (paid) {
        const reasonToUse = pendingCancellationReasonRef.current || 'Annulation';
        const hostRefundOpts = mustPayRefundViaStripe && amountToReverse > 0
          ? { penaltyTrackingId: pendingPenaltyId ?? undefined, hostRefundAmountXOF: amountToReverseXOF }
          : undefined;
        const ok = await applyVehicleCancellationAfterPayment(booking.id, reasonToUse, hostRefundOpts);
        if (cancelled) return;
        resetPendingStripeState();
        pendingCancellationReasonRef.current = null;
        if (ok) {
          onCancelled();
          onClose();
          setSelectedReason('');
          setReason('');
          setIncludePenaltyInPayment(true);
          Alert.alert('Succès', 'La réservation a été annulée et le paiement a été effectué.');
        } else {
          Alert.alert('Erreur', 'Paiement reçu mais l\'annulation n\'a pas pu être enregistrée. Contactez le support.');
        }
      }
    };
    poll();
    const interval = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [visible, stripeCheckoutOpened, waveCheckoutOpened, pendingPenaltyId, pendingStripeSessionId, pendingWaveCheckoutToken, booking, mustPayRefundViaStripe, amountToReverse, amountToReverseXOF, checkPenaltyPaymentStatus, applyVehicleCancellationAfterPayment, resetPendingStripeState, onCancelled, onClose]);

  useEffect(() => {
    if (!stripeCheckoutOpened || !pendingStripeStartedAt) return;
    const timer = setInterval(() => {
      const elapsed = Date.now() - pendingStripeStartedAt;
      const remainingMs = Math.max(0, STRIPE_PENDING_TIMEOUT_MS - elapsed);
      setStripeTimeLeftSec(Math.floor(remainingMs / 1000));
      if (remainingMs <= 0) {
        resetPendingStripeState();
        Alert.alert('Paiement expiré', 'Le délai de paiement est dépassé. Remboursement et pénalité restent à régler (contactez le support ou Remboursements & Pénalités).');
        onClose();
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [stripeCheckoutOpened, pendingStripeStartedAt, resetPendingStripeState, onClose]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const wasBackground = appStateRef.current === 'background' || appStateRef.current === 'inactive';
      const hasPendingPayment = (stripeCheckoutOpened || waveCheckoutOpened) && pendingPenaltyId;
      if (wasBackground && nextState === 'active' && hasPendingPayment) {
        setTimeout(() => verifyPenaltyPaymentNowRef.current(), 1500);
      }
      appStateRef.current = nextState;
    });
    return () => sub.remove();
  }, [stripeCheckoutOpened, waveCheckoutOpened, pendingPenaltyId]);

  useEffect(() => {
    if (!visible || !pendingPenaltyId) return;
    const handleUrl = (url: string | null) => {
      if (!url) return;
      const typeMatch = url.match(/payment_type=([^&]+)/);
      if (typeMatch?.[1] !== 'penalty') return;
      const idMatch = url.match(/penalty_tracking_id=([^&]+)/);
      const tokenMatch = url.match(/checkout_token=([^&]+)/);
      const waveMatch = url.match(/[?&]wave=([^&]+)/);
      const isWave = waveMatch && ['1', 'true', 'yes'].includes(String(waveMatch[1]).toLowerCase());
      if (isWave && pendingWaveCheckoutToken && tokenMatch) {
        const urlToken = decodeURIComponent(tokenMatch[1]);
        if (urlToken === pendingWaveCheckoutToken) {
          setTimeout(() => verifyPenaltyPaymentNowRef.current(), 1000);
        }
      } else if (!isWave && idMatch) {
        const id = decodeURIComponent(idMatch[1]);
        if (id === pendingPenaltyId) {
          setTimeout(() => verifyPenaltyPaymentNowRef.current(), 1000);
        }
      }
    };
    Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [visible, pendingPenaltyId, pendingWaveCheckoutToken]);

  if (!booking) return null;

  const isBookingCompleted = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endDate = new Date(booking.end_date);
    endDate.setHours(0, 0, 0, 0);
    return endDate < today;
  };

  const bookingIsCompleted = isBookingCompleted();

  const handleCancel = async () => {
    if (bookingIsCompleted) {
      Alert.alert('Annulation impossible', 'Cette réservation est terminée et ne peut plus être annulée.');
      return;
    }

    if (!selectedReason || !user) {
      Alert.alert('Erreur', 'Veuillez sélectionner une cause d\'annulation');
      return;
    }

    setIsConfirming(true);

    try {
      const reasonLabel = cancellationReasons.find((r) => r.value === selectedReason)?.label || selectedReason;
      const effectivePenaltyMethod = (penalty > 0 && !includePenaltyInPayment) ? 'deduct_from_next_booking' : penaltyPaymentMethod;
      const fullReason = reason.trim() ? `${reasonLabel}: ${reason.trim()}` : reasonLabel;

      /** Popup : on ne paie que la pénalité. Le remboursement se règle dans l'onglet Remboursements. */
      const mustPayPenaltyNow = penalty > 0 && includePenaltyInPayment;
      const needPaymentFirst = isOwner && mustPayPenaltyNow;

      // Flux paiement d'abord (comme résidence) : créer penalty_tracking, ouvrir Stripe. Annulation après confirmation paiement.
      const vehicleOwnerId = booking.vehicle?.owner_id;
      let vehicleRenterId = booking.renter_id;
      if (needPaymentFirst && vehicleOwnerId && !vehicleRenterId) {
        const { data: row } = await supabase.from('vehicle_bookings').select('renter_id').eq('id', booking.id).single();
        vehicleRenterId = row?.renter_id ?? undefined;
      }
      if (needPaymentFirst && vehicleOwnerId && vehicleRenterId) {
        if (effectivePenaltyMethod === 'wave' && currency !== 'XOF') {
          setIsConfirming(false);
          Alert.alert('Wave : XOF requis', 'Le paiement Wave n\'accepte que le Franc CFA (FCFA). Passez en CFA ou choisissez la carte.');
          return;
        }

        const paymentMethod = effectivePenaltyMethod === 'wave' ? 'wave' : 'card';
        const { data: insertedPenalty, error: penaltyErr } = await supabase
          .from('penalty_tracking')
          .insert({
            booking_id: null,
            vehicle_booking_id: booking.id,
            host_id: vehicleOwnerId,
            guest_id: vehicleRenterId,
            penalty_amount: penalty,
            penalty_type: 'host_cancellation',
            status: 'pending',
            payment_method: paymentMethod,
            service_type: 'vehicle',
          })
          .select('id')
          .single();

        if (penaltyErr || !insertedPenalty?.id) {
          setIsConfirming(false);
          Alert.alert('Erreur', penaltyErr?.message || 'Impossible de préparer le paiement.');
          return;
        }

        const amountToChargeXof = Math.round(penalty);
        pendingCancellationReasonRef.current = fullReason;
        setPendingPenaltyId(insertedPenalty.id);
        setIsConfirming(false);

        try {
          const amountNum = Number(amountToChargeXof);
          if (!Number.isFinite(amountNum) || amountNum <= 0) {
            throw new Error('Montant invalide pour le paiement');
          }
          if (effectivePenaltyMethod === 'wave') {
            setWaveCheckoutOpened(true);
            const checkoutToken = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
            const result = await createWaveCheckoutSession({
              payment_type: 'penalty',
              penalty_tracking_id: insertedPenalty.id,
              penalty_id: insertedPenalty.id,
              booking_id: booking.id,
              amount: amountNum,
              property_title: 'Pénalité annulation véhicule - AkwaHome',
              checkout_token: checkoutToken,
              return_to_app: true,
              app_scheme: 'akwahomemobile',
              client: 'mobile',
              booking_type: 'vehicle',
            });
            setPendingWaveCheckoutToken(result.checkout_token ?? checkoutToken);
            await openWavePayment(result.wave_launch_url);
          } else {
            setStripeCheckoutOpened(true);
            setPendingStripeStartedAt(Date.now());
            const body: Record<string, unknown> = {
              payment_type: 'penalty',
              booking_id: booking.id,
              penalty_tracking_id: insertedPenalty.id,
              amount: amountNum,
              refund_amount_xof: 0,
              property_title: 'Pénalité annulation véhicule - AkwaHome',
              return_to_app: true,
              app_scheme: 'akwahomemobile',
              client: 'mobile',
              booking_type: 'vehicle',
            };
            if (currency === 'EUR' && rates?.EUR && rates.EUR > 0) { body.currency = 'eur'; body.rate = rates.EUR; }
            const checkoutResult = await createCheckoutSession(body);
            if (checkoutResult.session_id) {
              setPendingStripeSessionId(checkoutResult.session_id);
            }
            await Linking.openURL(checkoutResult.url);
          }
        } catch (e: unknown) {
          setIsConfirming(false);
          Alert.alert('Erreur', e instanceof Error ? e.message : 'Impossible d\'ouvrir le paiement');
          resetPendingStripeState();
        }
        return;
      }

      // Récupérer les informations complètes de la réservation pour les emails
      const { data: bookingData, error: bookingFetchError } = await supabase
        .from('vehicle_bookings')
        .select(`
          *,
          vehicle:vehicles(
            brand,
            model,
            cancellation_policy,
            owner_id
          ),
          renter:profiles!vehicle_bookings_renter_id_fkey(
            first_name,
            last_name,
            email
          )
        `)
        .eq('id', booking.id)
        .single();

      if (bookingFetchError) {
        throw bookingFetchError;
      }

      let penaltyToStore = penalty;
      let guestRefundResolved = refundAmount;
      if (!isOwner) {
        const pm = (bookingData as { payment_method?: string | null }).payment_method;
        const onPlatform = pm === 'card' || pm === 'wave';
        if (!onPlatform && bookingData.status !== 'pending') {
          const { data: cr } = await supabase
            .from('platform_commission_due')
            .select('status, amount_due')
            .eq('booking_id', booking.id)
            .eq('booking_type', 'vehicle')
            .maybeSingle();
          if (cr?.status === 'paid' && guestCancellationInfo) {
            const policyRef = guestCancellationInfo.refundAmount ?? 0;
            const ded = Math.round(Number(cr.amount_due || 0));
            guestRefundResolved = Math.max(0, policyRef - ded);
            penaltyToStore = Math.max(0, Number(bookingData.total_price ?? 0) - guestRefundResolved);
          }
        }
      }

      if (cashNoHandoverYet) {
        guestRefundResolved = 0;
        if (!isOwner) {
          penaltyToStore = 0;
        }
      }

      // Mettre à jour le statut via Supabase directement
      const { error: updateError } = await supabase
        .from('vehicle_bookings')
        .update({
          status: 'cancelled',
          cancelled_at: new Date().toISOString(),
          cancelled_by: user.id,
          cancellation_reason: `[Annulé par ${isOwner ? 'le propriétaire' : 'le locataire'}] ${fullReason}`,
          cancellation_penalty: penaltyToStore,
        })
        .eq('id', booking.id);

      if (updateError) throw updateError;

      // Propriétaire annule et doit reverser : créer host_refund_due (règlement dans onglet Remboursements)
      if (isOwner && mustPayRefundViaStripe && amountToReverse > 0 && bookingData?.vehicle?.owner_id) {
        try {
          await supabase.from('host_refund_due').insert({
            host_id: bookingData.vehicle.owner_id,
            booking_type: 'vehicle',
            booking_id: booking.id,
            amount_due: Math.round(amountToReverseXOF),
            status: 'pending',
            penalty_tracking_id: null,
          });
        } catch (e) {
          console.error('Erreur création host_refund_due:', e);
        }
      }

      // Locataire annule, paiement plateforme et propriétaire déjà versé : le propriétaire reverse à AkwaHome
      // au prorata de host_net (jamais le total payé par le locataire comme proxy du net).
      if (!isOwner && guestRefundResolved > 0 && renterPaidViaPlatform && ownerHasReceivedMoney && bookingData?.vehicle?.owner_id) {
        const vbTotalPrice = Math.max(0, Number(bookingData?.total_price) || 0);
        let vbHostNetAmount = Math.max(0, Number((bookingData as { host_net_amount?: number }).host_net_amount) || 0);
        if (vbHostNetAmount <= 0) {
          const { data: vCalc } = await supabase
            .from('booking_calculation_details')
            .select('host_net_amount')
            .eq('booking_id', booking.id)
            .eq('booking_type', 'vehicle')
            .maybeSingle();
          if (vCalc?.host_net_amount != null) vbHostNetAmount = Math.round(Number(vCalc.host_net_amount));
        }
        if (vbHostNetAmount <= 0 && vbTotalPrice > 0) {
          const basePriceWithDriver = Math.round(vbTotalPrice / getTravelerServiceFeeTtcMultiplier('vehicle'));
          vbHostNetAmount = Math.max(
            0,
            basePriceWithDriver - calculateHostCommission(basePriceWithDriver, 'vehicle').hostCommission,
          );
        }
        let ownerReimbursementAmount = 0;
        if (vbTotalPrice > 0 && vbHostNetAmount > 0) {
          ownerReimbursementAmount = Math.round((guestRefundResolved / vbTotalPrice) * vbHostNetAmount);
          ownerReimbursementAmount = Math.min(vbHostNetAmount, Math.max(0, ownerReimbursementAmount));
        } else if (guestRefundResolved > 0) {
          console.warn('[VehicleCancellation] host_net indisponible pour annulation locataire', { bookingId: booking.id });
        }
        if (ownerReimbursementAmount > 0) {
          try {
            const { data: existingDue } = await supabase
              .from('host_refund_due')
              .select('id')
              .eq('booking_type', 'vehicle')
              .eq('booking_id', booking.id)
              .eq('status', 'pending')
              .maybeSingle();
            if (!existingDue?.id) {
              const { error: dueErr } = await supabase.from('host_refund_due').insert({
                host_id: bookingData.vehicle.owner_id,
                booking_type: 'vehicle',
                booking_id: booking.id,
                amount_due: ownerReimbursementAmount,
                status: 'pending',
                penalty_tracking_id: null,
              });
              if (dueErr) console.error('Erreur création host_refund_due (annulation locataire):', dueErr);
            }
          } catch (e) {
            console.error('Erreur création host_refund_due (annulation locataire):', e);
          }
        }
      }

      // Envoyer les emails de notification
      const vehicleTitle = bookingData?.vehicle
        ? `${bookingData.vehicle.brand || ''} ${bookingData.vehicle.model || ''}`.trim()
        : 'Véhicule';
      const startDate = booking.start_date;
      const endDate = booking.end_date;
      const startDateTime = booking.start_datetime || null;
      const endDateTime = booking.end_datetime || null;
      const renterEmail = bookingData?.renter?.email || user?.email;

      const invokeSendEmail = async (body: { type: string; to: string; data: Record<string, unknown> }) => {
        const { data: res, error } = await supabase.functions.invoke('send-email', { body });
        if (error) {
          console.warn('[VehicleCancellationModal] send-email erreur:', body.type, error);
          return false;
        }
        if (res?.error) {
          console.warn('[VehicleCancellationModal] send-email retour:', body.type, res.error);
          return false;
        }
        return true;
      };

      try {
        if (isOwner && renterEmail) {
          await invokeSendEmail({
            type: 'vehicle_booking_cancelled_by_owner',
            to: renterEmail,
            data: {
              renterName: bookingData?.renter?.first_name || 'Cher client',
              vehicleTitle,
              startDate,
              endDate,
              startDateTime,
              endDateTime,
              reason: fullReason,
              refundAmount,
            },
          });
        } else if (!isOwner) {
          if (bookingData?.vehicle?.owner_id) {
            const { data: ownerProfile } = await supabase
              .from('profiles')
              .select('email, first_name')
              .eq('user_id', bookingData.vehicle.owner_id)
              .single();
            if (ownerProfile?.email) {
              await invokeSendEmail({
                type: 'vehicle_booking_cancelled_by_renter',
                to: ownerProfile.email,
                data: {
                  ownerName: ownerProfile.first_name || 'Cher propriétaire',
                  vehicleTitle,
                  startDate,
                  endDate,
                  startDateTime,
                  endDateTime,
                  reason: fullReason,
                  penaltyAmount: isOwner ? penalty : penaltyToStore,
                },
              });
            }
          }
          if (renterEmail) {
            await invokeSendEmail({
              type: 'vehicle_booking_cancelled_by_renter_confirmation',
              to: renterEmail,
              data: {
                renterName: bookingData?.renter?.first_name || 'Cher client',
                vehicleTitle,
                startDate,
                endDate,
                startDateTime,
                endDateTime,
                reason: fullReason,
                penaltyAmount: penaltyToStore,
                refundAmount: guestRefundResolved,
              },
            });
          }
        }

        await invokeSendEmail({
          type: 'vehicle_booking_cancelled_admin',
          to: 'contact@akwahome.com',
          data: {
            bookingId: booking.id,
            vehicleTitle,
            cancelledBy: isOwner ? 'propriétaire' : 'locataire',
            renterName: bookingData?.renter ? `${bookingData.renter.first_name || ''} ${bookingData.renter.last_name || ''}`.trim() : 'N/A',
            startDate,
            endDate,
            startDateTime,
            endDateTime,
            reason: fullReason,
            penaltyAmount: isOwner ? penalty : penaltyToStore,
            totalPrice: booking.total_price,
          },
        });
      } catch (emailError) {
        console.warn('[VehicleCancellationModal] Erreur envoi email annulation:', emailError);
      }

      // Propriétaire : créer penalty_tracking pour pénalité. Stripe uniquement pour pénalité (le remboursement se règle dans onglet Remboursements).
      if (isOwner && booking.vehicle?.owner_id && (refundAmount > 0 || penalty > 0)) {
        const { data: bookingRow } = await supabase
          .from('vehicle_bookings')
          .select('renter_id')
          .eq('id', booking.id)
          .single();

        if (bookingRow?.renter_id) {
          const payMethod = effectivePenaltyMethod === 'deduct_from_next_booking' ? effectivePenaltyMethod : (effectivePenaltyMethod === 'wave' ? 'wave' : 'card');
          const { data: insertedPenalty, error: penaltyErr } = await supabase
            .from('penalty_tracking')
            .insert({
              booking_id: null,
              vehicle_booking_id: booking.id,
              host_id: booking.vehicle.owner_id,
              guest_id: bookingRow.renter_id,
              penalty_amount: penalty,
              penalty_type: 'host_cancellation',
              status: 'pending',
              payment_method: payMethod,
              service_type: 'vehicle',
            })
            .select('id')
            .single();

          if (!penaltyErr && insertedPenalty?.id) {
            const mustPayPenaltyNow = penalty > 0 && includePenaltyInPayment;
            const amountToCharge = mustPayPenaltyNow ? Math.round(penalty) : 0;

            if (amountToCharge > 0) {
              setPendingPenaltyId(insertedPenalty.id);
              setIsConfirming(false);
              try {
                const amountNum = Number(amountToCharge);
                if (effectivePenaltyMethod === 'wave' && currency !== 'XOF') {
                  Alert.alert('Wave : XOF requis', 'Le paiement Wave n\'accepte que le Franc CFA (FCFA). Passez en CFA ou choisissez la carte.');
                  return;
                }
                if (effectivePenaltyMethod === 'wave') {
                  setWaveCheckoutOpened(true);
                  const checkoutToken = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
                  const result = await createWaveCheckoutSession({
                    payment_type: 'penalty',
                    penalty_tracking_id: insertedPenalty.id,
                    penalty_id: insertedPenalty.id,
                    booking_id: booking.id,
                    amount: Number.isFinite(amountNum) ? amountNum : amountToCharge,
                    property_title: 'Pénalité annulation véhicule - AkwaHome',
                    checkout_token: checkoutToken,
                    return_to_app: true,
                    app_scheme: 'akwahomemobile',
                    client: 'mobile',
                    booking_type: 'vehicle',
                  });
                  setPendingWaveCheckoutToken(result.checkout_token ?? checkoutToken);
                  await openWavePayment(result.wave_launch_url);
                } else {
                  setStripeCheckoutOpened(true);
                  setPendingStripeStartedAt(Date.now());
                  const body: Record<string, unknown> = {
                    payment_type: 'penalty',
                    booking_id: booking.id,
                    penalty_tracking_id: insertedPenalty.id,
                    amount: Number.isFinite(amountNum) ? amountNum : amountToCharge,
                    refund_amount_xof: 0,
                    property_title: 'Pénalité annulation véhicule - AkwaHome',
                    return_to_app: true,
                    app_scheme: 'akwahomemobile',
                    client: 'mobile',
                    booking_type: 'vehicle',
                  };
                  if (currency === 'EUR' && rates?.EUR && rates.EUR > 0) {
                    body.currency = 'eur';
                    body.rate = rates.EUR;
                  }
                  const checkoutResult = await createCheckoutSession(body);
                  if (checkoutResult.session_id) {
                    setPendingStripeSessionId(checkoutResult.session_id);
                  }
                  await Linking.openURL(checkoutResult.url);
                }
              } catch (e: unknown) {
                Alert.alert('Erreur', e instanceof Error ? e.message : 'Impossible d\'ouvrir le paiement');
                resetPendingStripeState();
              }
              return;
            }
          }
        }
      }

      Alert.alert('Succès', 'La réservation a été annulée avec succès.');
      onCancelled();
      onClose();
      setSelectedReason('');
      setReason('');
      setIncludePenaltyInPayment(true);
    } catch (error: any) {
      console.error('Erreur annulation:', error);
      Alert.alert('Erreur', error.message || "Impossible d'annuler la réservation");
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleContainer}>
              <Ionicons name="alert-circle-outline" size={24} color="#ef4444" />
              <Text style={styles.headerTitle}>Annuler la réservation</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color="#1e293b" />
            </TouchableOpacity>
          </View>

          <ScrollView 
            style={styles.content} 
            contentContainerStyle={styles.contentContainer}
            showsVerticalScrollIndicator={true}
            nestedScrollEnabled={true}
            keyboardShouldPersistTaps="handled"
          >
            {(stripeCheckoutOpened || waveCheckoutOpened) && pendingPenaltyId ? (
              <View style={styles.pendingCard}>
                <ActivityIndicator size="small" color="#e67e22" />
                <Text style={styles.pendingTitle}>Paiement en attente</Text>
                <Text style={styles.pendingText}>
                  Revenez dans l'app après avoir terminé le paiement (pénalité). Le remboursement se règle dans l'onglet Remboursements.
                </Text>
                {lastPaymentStatus != null && (
                  <Text style={styles.pendingStatus}>Statut : {lastPaymentStatus}</Text>
                )}
                {stripeTimeLeftSec > 0 && (
                  <Text style={styles.pendingTimer}>
                    Expiration dans {Math.floor(stripeTimeLeftSec / 60)} min {stripeTimeLeftSec % 60} s
                  </Text>
                )}
                <TouchableOpacity
                  style={styles.abandonButton}
                  onPress={() => {
                    Alert.alert(
                      'Abandonner le paiement ?',
                      'Si vous avez déjà payé, la réservation sera mise à jour sous peu. Sinon, la pénalité et le remboursement restent à régler (onglet Remboursements).',
                      [
                        { text: 'Continuer', style: 'cancel' },
                        { text: 'Abandonner', style: 'destructive', onPress: () => { resetPendingStripeState(); onClose(); } },
                      ]
                    );
                  }}
                >
                  <Text style={styles.abandonButtonText}>Abandonner</Text>
                </TouchableOpacity>
              </View>
            ) : bookingIsCompleted ? (
              <View style={styles.warningContainer}>
                <Ionicons name="information-circle" size={48} color="#ef4444" />
                <Text style={styles.warningText}>
                  Cette réservation est terminée et ne peut plus être annulée.
                </Text>
              </View>
            ) : (
              <>
                {/* Informations */}
                <View style={styles.infoCard}>
                  <Text style={styles.infoTitle}>Informations</Text>
                  {booking.status === 'pending' ? (
                    <Text style={styles.infoText}>
                      Cette demande est en attente de confirmation. L'annulation est gratuite car aucun paiement n'a encore été effectué.
                    </Text>
                  ) : !canConfirmCancellation ? (
                    <Text style={styles.infoText}>
                      {penaltyDescription}
                      {'\n\n'}
                      L'annulation de cette réservation n'est pas possible (politique non remboursable).
                    </Text>
                  ) : (
                    <Text style={styles.infoText}>
                      {penaltyDescription}
                      {isOwner ? (
                        <>
                          {'\n\n'}
                          {penalty > 0 ? (
                            <>
                              Vous serez pénalisé de {formatPrice(penalty)}.
                              {mustPayRefundViaStripe && ` Le remboursement (${formatPrice(amountToReverse)}) se règle dans l'onglet Remboursements.`}
                            </>
                          ) : (
                            <>
                              Aucune pénalité ne sera appliquée.
                              {mustPayRefundViaStripe && ` Le remboursement (${formatPrice(amountToReverse)}) se règle dans l'onglet Remboursements.`}
                            </>
                          )}
                        </>
                      ) : null}
                    </Text>
                  )}
                </View>

                {isOwner &&
                  booking.status !== 'pending' &&
                  !renterPaidViaPlatform &&
                  commissionPaidForCashBooking === true &&
                  ownerCashCommissionAmount > 0 && (
                  <View
                    style={[
                      styles.infoCard,
                      { backgroundColor: '#e3f2fd', borderWidth: 1, borderColor: '#90caf9' },
                    ]}
                  >
                    <Text style={styles.infoTitle}>Commission déjà payée à AkwaHome</Text>
                    <Text style={styles.infoText}>
                      Vous avez réglé {formatPrice(ownerCashCommissionAmount)} de commission sur cette location (hors
                      plateforme). Le montant net perçu et les remboursements affichés en tiennent compte.
                    </Text>
                  </View>
                )}

                {/* Détail du calcul */}
                {!isOwner && guestCancellationInfo?.breakdown && (
                  <BreakdownSection
                    title="Détail du calcul"
                    rows={[
                      { label: 'Nombre total de jours', value: String(guestCancellationInfo.breakdown.totalNights) },
                      ...(guestCancellationInfo.breakdown.nightsElapsed != null
                        ? [{ label: 'Jours consommés', value: String(guestCancellationInfo.breakdown.nightsElapsed) }]
                        : []),
                      { label: 'Jours restants', value: String(guestCancellationInfo.breakdown.remainingNights) },
                      { label: 'Prix par jour (base)', value: formatPrice(guestCancellationInfo.breakdown.pricePerNightUsed) },
                      { label: 'Montant jours restants', value: formatPrice(guestCancellationInfo.breakdown.remainingNightsAmount) },
                      { label: 'Taux remboursement', value: `${guestCancellationInfo.breakdown.refundRatePercent}%` },
                    ]}
                    rule={guestCancellationInfo.breakdown.appliedRule}
                  />
                )}
                {isOwner && ownerResult?.breakdown && (
                  <BreakdownSection
                    title="Détail du calcul (prorata net)"
                    rows={[
                      { label: 'Nombre total de jours', value: String(ownerResult.breakdown.totalDays) },
                      ...(ownerResult.breakdown.daysElapsed != null
                        ? [{ label: 'Jours consommés', value: String(ownerResult.breakdown.daysElapsed) }]
                        : []),
                      { label: 'Jours restants', value: String(ownerResult.breakdown.remainingDays) },
                      { label: 'Montant net perçu par le propriétaire', value: formatPrice(ownerNetAmount) },
                      { label: 'Taux pénalité', value: `${ownerResult.breakdown.penaltyRatePercent}%` },
                      ...(mustPayRefundViaStripe && amountToReverse > 0 && totalPriceForOwner > 0
                        ? [
                            { label: 'Remboursement locataire', value: formatPrice(refundAmount) },
                            { label: 'Total payé (réservation)', value: formatPrice(totalPriceForOwner) },
                            { label: 'Formule', value: '(Remb. / Total) × Net' },
                            { label: 'Montant net à reverser', value: formatPrice(amountToReverse) },
                          ]
                        : []),
                    ]}
                    rule={ownerResult.breakdown.appliedRule}
                  />
                )}

                {/* Raison */}
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>Raison de l'annulation *</Text>
                  {cancellationReasons.map((reasonOption) => (
                    <TouchableOpacity
                      key={reasonOption.value}
                      style={[
                        styles.reasonOption,
                        selectedReason === reasonOption.value && styles.reasonOptionSelected,
                      ]}
                      onPress={() => setSelectedReason(reasonOption.value)}
                    >
                      <View style={styles.reasonRadio}>
                        {selectedReason === reasonOption.value && (
                          <View style={styles.reasonRadioSelected} />
                        )}
                      </View>
                      <Text style={styles.reasonLabel}>{reasonOption.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Détails supplémentaires */}
                {selectedReason && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Détails supplémentaires (optionnel)</Text>
                    <TextInput
                      style={styles.textInput}
                      value={reason}
                      onChangeText={setReason}
                      placeholder="Ajoutez des détails sur la raison de l'annulation..."
                      multiline
                      numberOfLines={4}
                      textAlignVertical="top"
                    />
                  </View>
                )}

                {/* Détails financiers et Comment le remboursement va se passer - uniquement quand le propriétaire doit reverser */}
                {isOwner && refundAmount > 0 && (mustPayRefundViaStripe || !renterPaidViaPlatform) && (
                  <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Détails financiers</Text>
                    {mustPayRefundViaStripe && (
                      <>
                        <View style={{ marginBottom: 8 }}>
                          <Text style={styles.reasonLabel}>Remboursement au locataire : {formatPrice(refundAmount)}</Text>
                        </View>
                        {amountToReverse > 0 && (
                          <View style={{ marginBottom: 8 }}>
                            <Text style={[styles.reasonLabel, { fontWeight: '600', color: '#c62828' }]}>
                              Montant net à reverser : {formatPrice(amountToReverse)}
                            </Text>
                          </View>
                        )}
                      </>
                    )}
                    {!renterPaidViaPlatform && (
                      <View style={{ marginBottom: 8 }}>
                        <Text style={[styles.reasonLabel, { fontWeight: '600', color: '#c62828' }]}>
                          À rembourser au locataire : {formatPrice(refundAmount)}
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Comment le remboursement va se passer - montants uniquement quand propriétaire doit reverser */}
                {refundAmount > 0 && (
                  <View style={styles.refundProcessBox}>
                    <Text style={styles.refundProcessTitle}>Comment le remboursement va se passer</Text>
                    {isOwner ? (
                      mustPayRefundViaStripe ? (
                        <Text style={styles.refundProcessText}>
                          Vous reversez {formatPrice(amountToReverse)} (montant net) — à régler dans l'onglet Remboursements de la page Remboursements & Pénalités.
                        </Text>
                      ) : !renterPaidViaPlatform ? (
                        <Text style={styles.refundProcessText}>
                          {ownerReceivedCashAtHandover
                            ? `Le locataire a payé en espèces ou par virement. Vous devez le rembourser directement (${formatPrice(refundAmount)}). La plateforme ne peut pas effectuer ce remboursement.`
                            : `Paiement prévu en espèces ou par virement à la remise du véhicule : avant le début de la location, l'argent n'a en principe pas encore été remis. Organisez le remboursement avec le locataire si un montant (${formatPrice(refundAmount)}) est dû selon la politique.`}
                        </Text>
                      ) : (
                        <Text style={styles.refundProcessText}>
                          Le remboursement au locataire sera effectué par AkwaHome. Aucun paiement de votre part.
                        </Text>
                      )
                    ) : renterPaidViaPlatform ? (
                      <Text style={styles.refundProcessText}>
                        Le montant de {formatPrice(refundAmount)} sera remboursé sur votre moyen de paiement initial sous 72 heures ouvrées.
                      </Text>
                    ) : (
                      <Text style={styles.refundProcessText}>
                        {ownerReceivedCashAtHandover
                          ? `Vous avez payé en espèces ou par virement : le propriétaire doit vous rembourser directement (${formatPrice(refundAmount)}).`
                          : `Paiement prévu en espèces ou par virement à la remise du véhicule : avant le début de la location, l'argent n'a en principe pas encore été remis au propriétaire. Convienez avec lui si un remboursement de ${formatPrice(refundAmount)} s'applique selon la politique.`}
                      </Text>
                    )}
                  </View>
                )}

                {/* Paiement : uniquement pénalité ici. Le remboursement se règle dans l'onglet Remboursements. */}
                {isOwner && (refundAmount > 0 || penalty > 0) && (
                  <View style={styles.penaltyPaymentSection}>
                    {mustPayRefundViaStripe ? (
                      <>
                        <Text style={styles.sectionTitle}>
                          Remboursement à régler dans l'onglet Remboursements
                        </Text>
                        <View style={[styles.reasonOption, { opacity: 1 }]}>
                          <Ionicons name="information-circle" size={20} color="#e67e22" />
                          <Text style={styles.reasonLabel}>
                            Vous reversez {formatPrice(amountToReverse)} (montant net) — à régler dans l'onglet Remboursements de la page Remboursements & Pénalités. Ici vous ne réglez que la pénalité.
                          </Text>
                        </View>
                        {penalty > 0 && (
                          <>
                            <Text style={[styles.sectionTitle, { marginTop: 16, marginBottom: 8 }]}>
                              Pénalité AkwaHome — comment la régler ?
                            </Text>
                            <TouchableOpacity
                              style={[styles.reasonOption, includePenaltyInPayment && styles.reasonOptionSelected]}
                              onPress={() => setIncludePenaltyInPayment(true)}
                            >
                              <View style={styles.reasonRadio}>
                                {includePenaltyInPayment && <View style={styles.reasonRadioSelected} />}
                              </View>
                              <Text style={styles.reasonLabel}>
                                Régler la pénalité maintenant (carte ou Wave)
                              </Text>
                            </TouchableOpacity>
                            {includePenaltyInPayment && (
                              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                                <TouchableOpacity
                                  style={[styles.reasonOption, { flex: 1 }, penaltyPaymentMethod === 'card' && styles.reasonOptionSelected]}
                                  onPress={() => setPenaltyPaymentMethod('card')}
                                >
                                  <Ionicons name="card" size={20} color={penaltyPaymentMethod === 'card' ? '#e67e22' : '#666'} />
                                  <Text style={styles.reasonLabel}>Carte</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[styles.reasonOption, { flex: 1 }, penaltyPaymentMethod === 'wave' && styles.reasonOptionSelected]}
                                  onPress={() => setPenaltyPaymentMethod('wave')}
                                >
                                  <Ionicons name="phone-portrait" size={20} color={penaltyPaymentMethod === 'wave' ? '#e67e22' : '#666'} />
                                  <Text style={styles.reasonLabel}>Wave</Text>
                                </TouchableOpacity>
                              </View>
                            )}
                            <TouchableOpacity
                              style={[styles.reasonOption, !includePenaltyInPayment && styles.reasonOptionSelected]}
                              onPress={() => setIncludePenaltyInPayment(false)}
                            >
                              <View style={styles.reasonRadio}>
                                {!includePenaltyInPayment && <View style={styles.reasonRadioSelected} />}
                              </View>
                              <Text style={styles.reasonLabel}>
                                Laisser AkwaHome prélever la pénalité sur ma prochaine réservation
                              </Text>
                            </TouchableOpacity>
                            <Text style={styles.penaltyPaymentNote}>
                              {includePenaltyInPayment
                                ? `Montant à payer ici : ${formatPrice(penalty)} (pénalité seule). Le remboursement se règle dans l'onglet Remboursements.`
                                : `Le remboursement (${formatPrice(amountToReverse)}) se règle dans l'onglet Remboursements. La pénalité sera déduite de vos prochains revenus.`}
                            </Text>
                          </>
                        )}
                        {penalty === 0 && refundAmount > 0 && (
                          <Text style={styles.penaltyPaymentNote}>
                            Aucune pénalité. Règlez le remboursement ({formatPrice(amountToReverse)}) dans l'onglet Remboursements.
                          </Text>
                        )}
                      </>
                    ) : !renterPaidViaPlatform && refundAmount > 0 ? (
                      <>
                        <Text style={styles.sectionTitle}>
                          Remboursement au locataire (espèces/virement)
                        </Text>
                        <View style={[styles.reasonOption, { opacity: 1 }]}>
                          <Ionicons name="cash" size={20} color="#e67e22" />
                          <Text style={styles.reasonLabel}>
                            {ownerReceivedCashAtHandover
                              ? `Le locataire a payé en espèces ou par virement. Vous devez le rembourser directement (${formatPrice(refundAmount)}). La plateforme ne peut pas effectuer ce remboursement.`
                              : `Paiement prévu en espèces ou par virement à la remise du véhicule. Avant le début de la location, l'argent n'a en principe pas encore été remis. Organisez le remboursement avec le locataire si un montant (${formatPrice(refundAmount)}) est dû.`}
                          </Text>
                        </View>
                        {penalty > 0 ? (
                          <>
                            <Text style={[styles.sectionTitle, { marginTop: 16, marginBottom: 8 }]}>
                              Pénalité AkwaHome — comment la régler ?
                            </Text>
                            <TouchableOpacity
                              style={[styles.reasonOption, includePenaltyInPayment && styles.reasonOptionSelected]}
                              onPress={() => setIncludePenaltyInPayment(true)}
                            >
                              <View style={styles.reasonRadio}>
                                {includePenaltyInPayment && <View style={styles.reasonRadioSelected} />}
                              </View>
                              <Text style={styles.reasonLabel}>
                                Régler la pénalité maintenant
                              </Text>
                            </TouchableOpacity>
                            {includePenaltyInPayment && (
                              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                                <TouchableOpacity
                                  style={[styles.reasonOption, { flex: 1 }, penaltyPaymentMethod === 'card' && styles.reasonOptionSelected]}
                                  onPress={() => setPenaltyPaymentMethod('card')}
                                >
                                  <Ionicons name="card" size={20} color={penaltyPaymentMethod === 'card' ? '#e67e22' : '#666'} />
                                  <Text style={styles.reasonLabel}>Carte</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[styles.reasonOption, { flex: 1 }, penaltyPaymentMethod === 'wave' && styles.reasonOptionSelected]}
                                  onPress={() => setPenaltyPaymentMethod('wave')}
                                >
                                  <Ionicons name="phone-portrait" size={20} color={penaltyPaymentMethod === 'wave' ? '#e67e22' : '#666'} />
                                  <Text style={styles.reasonLabel}>Wave</Text>
                                </TouchableOpacity>
                              </View>
                            )}
                            <TouchableOpacity
                              style={[styles.reasonOption, !includePenaltyInPayment && styles.reasonOptionSelected]}
                              onPress={() => setIncludePenaltyInPayment(false)}
                            >
                              <View style={styles.reasonRadio}>
                                {!includePenaltyInPayment && <View style={styles.reasonRadioSelected} />}
                              </View>
                              <Text style={styles.reasonLabel}>
                                Laisser AkwaHome prélever la pénalité sur ma prochaine réservation
                              </Text>
                            </TouchableOpacity>
                            <Text style={styles.penaltyPaymentNote}>
                              {includePenaltyInPayment
                                ? `Montant à payer : pénalité = ${formatPrice(penalty)}.`
                                : 'La pénalité sera déduite de vos prochains revenus.'}
                            </Text>
                          </>
                        ) : (
                          <Text style={styles.penaltyPaymentNote}>
                            Aucune pénalité. Remboursez le locataire directement.
                          </Text>
                        )}
                      </>
                    ) : (
                      <>
                        <View style={[styles.reasonOption, { opacity: 1 }]}>
                          <Ionicons name="checkmark-circle" size={20} color="#10b981" />
                          <Text style={styles.reasonLabel}>
                            Le remboursement au locataire sera effectué par AkwaHome. Aucun paiement de votre part pour le remboursement.
                          </Text>
                        </View>
                        {penalty > 0 ? (
                          <>
                            <Text style={[styles.sectionTitle, { marginTop: 16, marginBottom: 8 }]}>
                              Pénalité AkwaHome — comment la régler ?
                            </Text>
                            <TouchableOpacity
                              style={[styles.reasonOption, includePenaltyInPayment && styles.reasonOptionSelected]}
                              onPress={() => setIncludePenaltyInPayment(true)}
                            >
                              <View style={styles.reasonRadio}>
                                {includePenaltyInPayment && <View style={styles.reasonRadioSelected} />}
                              </View>
                              <Text style={styles.reasonLabel}>
                                Régler la pénalité maintenant par carte
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.reasonOption, !includePenaltyInPayment && styles.reasonOptionSelected]}
                              onPress={() => setIncludePenaltyInPayment(false)}
                            >
                              <View style={styles.reasonRadio}>
                                {!includePenaltyInPayment && <View style={styles.reasonRadioSelected} />}
                              </View>
                              <Text style={styles.reasonLabel}>
                                Laisser AkwaHome prélever la pénalité sur ma prochaine réservation
                              </Text>
                            </TouchableOpacity>
                            <Text style={styles.penaltyPaymentNote}>
                              {includePenaltyInPayment
                                ? `Montant à payer : pénalité seule = ${formatPrice(penalty)}.`
                                : 'Aucun paiement maintenant. La pénalité sera déduite de vos prochains revenus.'}
                            </Text>
                          </>
                        ) : (
                          <Text style={styles.penaltyPaymentNote}>
                            Aucune pénalité. Aucun paiement à effectuer.
                          </Text>
                        )}
                      </>
                    )}
                  </View>
                )}
              </>
            )}
          </ScrollView>

          {/* Footer */}
          {!bookingIsCompleted && (
            <View style={styles.footer}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => {
                  if ((stripeCheckoutOpened || waveCheckoutOpened) && pendingPenaltyId) {
                    Alert.alert(
                      'Abandonner ?',
                      'Si vous avez déjà payé, la réservation sera mise à jour sous peu.',
                      [
                        { text: 'Rester', style: 'cancel' },
                        { text: 'Fermer', style: 'destructive', onPress: () => { resetPendingStripeState(); onClose(); } },
                      ]
                    );
                  } else {
                    onClose();
                  }
                }}
              >
                <Text style={styles.cancelButtonText}>
                  {(stripeCheckoutOpened || waveCheckoutOpened) && pendingPenaltyId ? 'Fermer' : 'Annuler'}
                </Text>
              </TouchableOpacity>
              {(stripeCheckoutOpened || waveCheckoutOpened) && pendingPenaltyId ? (
                <TouchableOpacity
                  style={[styles.confirmButton, checkingPenaltyStatus && styles.confirmButtonDisabled]}
                  onPress={verifyPenaltyPaymentNow}
                  disabled={checkingPenaltyStatus}
                >
                  {checkingPenaltyStatus ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="card" size={20} color="#fff" />
                      <Text style={styles.confirmButtonText}>Vérifier le paiement</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[
                    styles.confirmButton,
                    (!selectedReason || !canConfirmCancellation || isConfirming) && styles.confirmButtonDisabled,
                  ]}
                  onPress={handleCancel}
                  disabled={!selectedReason || isConfirming || !canConfirmCancellation}
                >
                  {isConfirming ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="close-circle" size={20} color="#fff" />
                      <Text style={styles.confirmButtonText}>Confirmer l'annulation</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '95%',
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#1e293b',
  },
  closeButton: {
    padding: 4,
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 20,
  },
  pendingCard: {
    margin: 20,
    padding: 20,
    backgroundColor: '#fff7ed',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fed7aa',
    alignItems: 'center',
  },
  pendingTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#c2410c',
    marginTop: 8,
  },
  pendingText: {
    fontSize: 14,
    color: '#9a3412',
    marginTop: 8,
    textAlign: 'center',
  },
  pendingStatus: {
    fontSize: 13,
    color: '#666',
    marginTop: 6,
  },
  pendingTimer: {
    fontSize: 12,
    color: '#b45309',
    marginTop: 4,
  },
  abandonButton: {
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  abandonButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#c2410c',
  },
  warningContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  warningText: {
    fontSize: 16,
    color: '#ef4444',
    textAlign: 'center',
    marginTop: 16,
  },
  infoCard: {
    backgroundColor: '#fef2f2',
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#991b1b',
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    color: '#991b1b',
    lineHeight: 20,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1e293b',
    marginBottom: 12,
  },
  refundProcessBox: {
    marginBottom: 16,
    padding: 12,
    backgroundColor: '#FFEBEE',
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#c62828',
  },
  refundProcessTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#c62828',
    marginBottom: 6,
  },
  refundProcessText: {
    fontSize: 13,
    color: '#b71c1c',
    lineHeight: 20,
  },
  penaltyPaymentSection: {
    marginBottom: 24,
    padding: 16,
    backgroundColor: '#fff7ed',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  penaltyPaymentNote: {
    fontSize: 12,
    color: '#9a3412',
    marginTop: 12,
    lineHeight: 18,
  },
  payDirectlyOptions: {
    marginLeft: 16,
    marginTop: 8,
  },
  optionDisabled: {
    opacity: 0.6,
  },
  labelMuted: {
    color: '#6b7280',
  },
  reasonOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: '#f9fafb',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  reasonOptionSelected: {
    backgroundColor: '#eff6ff',
    borderColor: '#3b82f6',
  },
  reasonRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#9ca3af',
    marginRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  reasonRadioSelected: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#3b82f6',
  },
  reasonLabel: {
    fontSize: 14,
    color: '#1e293b',
    flex: 1,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    minHeight: 100,
    textAlignVertical: 'top',
  },
  footer: {
    flexDirection: 'row',
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#6b7280',
  },
  confirmButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: '#ef4444',
    gap: 8,
  },
  confirmButtonDisabled: {
    backgroundColor: '#9ca3af',
  },
  confirmButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
});

export default VehicleCancellationModal;

