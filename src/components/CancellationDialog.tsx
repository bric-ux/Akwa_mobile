import { useCashDue } from '../hooks/useCashDue';
import { depositState } from '../lib/depositPlan';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useBookingCancellation, CancellationInfo } from '../hooks/useBookingCancellation';
import { getCancellationPolicyLabel, getCancellationPolicyText, hostHasReceivedGuestCashProperty } from '../utils/cancellationPolicy';
import { useAuth } from '../services/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { formatPrice } from '../utils/priceCalculator';
import { inferOriginalSubtotal } from '../utils/amountUtils';
import { supabase } from '../services/supabase';

interface CancellationDialogProps {
  visible: boolean;
  onClose: () => void;
  booking: {
    id: string;
    check_in_date: string;
    check_out_date: string;
    total_price: number;
    status?: string;
    discount_amount?: number;
    /** Permet d'appliquer la règle commission espèces/virement sur le remboursement affiché */
    payment_method?: string | null;
    properties?: {
      title: string;
      price_per_night: number;
      cancellation_policy?: string | null;
      cleaning_fee?: number;
      taxes?: number;
      free_cleaning_min_days?: number | null;
    };
    property?: {
      title: string;
      price_per_night: number;
      cancellation_policy?: string | null;
      cleaning_fee?: number;
      taxes?: number;
      free_cleaning_min_days?: number | null;
    };
  };
  onCancelled: () => void;
}

const cancellationReasons = [
  { value: 'change_plans', label: 'Changement de plans' },
  { value: 'emergency', label: 'Urgence personnelle' },
  { value: 'property_issue', label: 'Problème avec la propriété' },
  { value: 'found_alternative', label: 'J\'ai trouvé une alternative' },
  { value: 'travel_restrictions', label: 'Restrictions de voyage' },
  { value: 'financial_reasons', label: 'Raisons financières' },
  { value: 'family_emergency', label: 'Urgence familiale' },
  { value: 'weather', label: 'Conditions météorologiques' },
  { value: 'other', label: 'Autre raison' }
];

const CancellationDialog: React.FC<CancellationDialogProps> = ({
  visible,
  onClose,
  booking,
  onCancelled,
}) => {
  const [selectedReason, setSelectedReason] = useState<string>('');
  const [reason, setReason] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [cancellationInfo, setCancellationInfo] = useState<CancellationInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  /** Hors CB/Wave : commission plateforme déjà payée par l'hôte → déduite du remboursement voyageur */
  const [cashCommissionMeta, setCashCommissionMeta] = useState<{
    loaded: boolean;
    paid: boolean;
    amountDue: number;
  }>({ loaded: false, paid: false, amountDue: 0 });
  const { cancelBooking, calculateCancellationInfo, loading } = useBookingCancellation();
  const { user } = useAuth();
  const { t } = useLanguage();
  const cashDue = useCashDue('property', booking?.id, visible);

  const property = booking.properties || booking.property;
  const cancellationPolicy = property?.cancellation_policy || null;
  const pricePerNight = property?.price_per_night || 0;

  // Prix effectif par nuit (montant réel payé pour l'hébergement) - cohérent avec modification
  const effectivePricePerNight = (() => {
    const prop = property;
    if (!prop || !booking.check_in_date || !booking.check_out_date) return undefined;
    const nights = Math.ceil(
      (new Date(booking.check_out_date).getTime() - new Date(booking.check_in_date).getTime()) / (1000 * 60 * 60 * 24)
    ) || 1;
    const subtotal = inferOriginalSubtotal(
      booking.total_price,
      nights,
      prop,
      booking.payment_method === 'card' || booking.payment_method === 'wave',
      (booking as any).service_fee,
    );
    return nights > 0 ? Math.round(subtotal / nights) : undefined;
  })();

  useEffect(() => {
    if (visible && booking?.id && user) {
      loadCancellationInfo();
    }
  }, [visible, booking?.id, booking?.check_in_date, booking?.check_out_date, booking?.total_price, booking?.status, cancellationPolicy, pricePerNight, effectivePricePerNight]);

  useEffect(() => {
    const pm = booking?.payment_method;
    const offPlatform = pm && pm !== 'card' && pm !== 'wave';
    if (!visible || !booking?.id || !offPlatform || booking.status === 'pending') {
      setCashCommissionMeta({ loaded: true, paid: false, amountDue: 0 });
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('platform_commission_due')
        .select('status, amount_due')
        .eq('booking_id', booking.id)
        .eq('booking_type', 'property')
        .maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        setCashCommissionMeta({ loaded: true, paid: false, amountDue: 0 });
        return;
      }
      setCashCommissionMeta({
        loaded: true,
        paid: data.status === 'paid',
        amountDue: Math.round(Number(data.amount_due || 0)),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, booking?.id, booking?.payment_method, booking?.status]);

  const loadCancellationInfo = async () => {
    if (!booking || !user) return;
    
    setLoadingInfo(true);
    try {
      const { data: calcRow } = await supabase
        .from('booking_calculation_details')
        .select('base_price, price_after_discount, discount_amount, effective_cleaning_fee, effective_taxes, service_fee, total_price')
        .eq('booking_id', booking.id)
        .eq('booking_type', 'property')
        .maybeSingle();

      const propertyStoredCalc = calcRow
        ? {
            base_price: Number(calcRow.base_price),
            price_after_discount: Number(calcRow.price_after_discount),
            discount_amount: Number(calcRow.discount_amount || 0),
            effective_cleaning_fee: Number(calcRow.effective_cleaning_fee || 0),
            effective_taxes: Number(calcRow.effective_taxes || 0),
            service_fee: Number(calcRow.service_fee),
            total_price: Number(calcRow.total_price),
          }
        : null;

      const info = await calculateCancellationInfo(
        booking.id,
        booking.check_in_date,
        booking.check_out_date,
        booking.total_price,
        pricePerNight,
        cancellationPolicy,
        booking.status ?? 'confirmed',
        undefined,
        effectivePricePerNight,
        propertyStoredCalc
      );
      setCancellationInfo(info);
    } catch (error) {
      console.error('Error loading cancellation info:', error);
    } finally {
      setLoadingInfo(false);
    }
  };

  const handleCancel = async () => {
    if (!selectedReason || !user || !cancellationInfo?.canCancel) {
      Alert.alert('Raison requise', 'Veuillez sélectionner une cause d\'annulation');
      return;
    }

    setIsConfirming(true);
    
    const reasonLabel = cancellationReasons.find(r => r.value === selectedReason)?.label || selectedReason;
    const fullReason = reason.trim() 
      ? `${reasonLabel}: ${reason.trim()}`
      : reasonLabel;
    
    const result = await cancelBooking(
      booking.id,
      user.id,
      fullReason,
      booking.check_in_date,
      booking.check_out_date,
      booking.total_price,
      pricePerNight,
      cancellationPolicy,
      booking.status ?? 'confirmed',
      effectivePricePerNight
    );

    if (result.success) {
      onCancelled();
      onClose();
      setSelectedReason('');
      setReason('');
    }
    
    setIsConfirming(false);
  };

  const getPolicyLabel = (policy: string | null) => {
    switch (policy) {
      case 'flexible':
        return 'Flexible';
      case 'moderate':
        return 'Modérée';
      case 'strict':
        return 'Stricte';
      case 'non_refundable':
        return 'Non remboursable';
      default:
        return policy ? 'Autre' : 'Non spécifiée';
    }
  };

  if ((!cancellationInfo && loadingInfo) || (cancellationInfo?.canCancel && cashDue === undefined)) {
    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={styles.overlay}>
          <View style={styles.container}>
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#2E7D32" />
              <Text style={styles.loadingText}>Calcul des informations d'annulation...</Text>
            </View>
          </View>
        </View>
      </Modal>
    );
  }

  if (!cancellationInfo?.canCancel) {
    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={styles.overlay}>
          <View style={styles.container}>
            <View style={styles.header}>
              <View style={styles.headerTitleContainer}>
                <Ionicons name="alert-circle-outline" size={24} color="#e74c3c" />
                <Text style={styles.title}>Annulation non autorisée</Text>
              </View>
              <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                <Ionicons name="close" size={24} color="#666" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
              <View style={[styles.alert, styles.alertError]}>
                <Ionicons name="alert-circle-outline" size={20} color="#e74c3c" />
                <View style={styles.alertContent}>
                  <Text style={styles.alertTitle}>Annulation non autorisée</Text>
                  <Text style={styles.alertText}>
                    Selon la politique d'annulation "{getPolicyLabel(cancellationPolicy)}" de cette propriété, vous ne pouvez plus annuler cette réservation.
                  </Text>
                </View>
              </View>

              <View style={styles.bookingInfo}>
                <Text style={styles.bookingTitle}>{property?.title || 'Propriété'}</Text>
                <View style={styles.bookingDetails}>
                  <Text style={styles.bookingDetailText}>
                    Arrivée : {new Date(booking.check_in_date).toLocaleDateString('fr-FR')}
                  </Text>
                  <Text style={styles.bookingDetailText}>
                    Politique : {getPolicyLabel(cancellationPolicy)}
                  </Text>
                  <Text style={styles.policyDescription}>
                    {getCancellationPolicyText(cancellationPolicy ?? undefined, 'property', t)}
                  </Text>
                </View>
              </View>
            </ScrollView>

            <View style={styles.footer}>
              <TouchableOpacity
                style={[styles.button, styles.closeButtonStyle]}
                onPress={onClose}
              >
                <Text style={styles.closeButtonText}>Fermer</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    );
  }

  const { refundPercentage, isInProgress, remainingNights, penaltyAmount, refundAmount, consumedNightsAmount = 0, cancellationFeeAmount = 0 } = cancellationInfo;
  const isPending = booking.status === 'pending';
  const deposit = depositState(cashDue, booking.check_in_date, booking.status);
  const guestPaidPlatformUi =
    (booking.payment_method === 'card' || booking.payment_method === 'wave') && !deposit.refundByHost;
  const hostAlreadyReceivedGuestCash =
    deposit.refundByHost ||
    !guestPaidPlatformUi &&
    hostHasReceivedGuestCashProperty({
      check_in_date: booking.check_in_date,
      payment_method: booking.payment_method,
    });
  const commissionDeductUi =
    !guestPaidPlatformUi &&
    !isPending &&
    cashCommissionMeta.loaded &&
    cashCommissionMeta.paid
      ? cashCommissionMeta.amountDue
      : 0;
  const finalRefundAmount = Math.max(0, (refundAmount ?? 0) - commissionDeductUi - deposit.unpaidCash);
  /**
   * Espèces / virement : tant que l'argent n'a pas été remis à l'hôte (demande en attente ou avant
   * l'arrivée), le voyageur n'a rien payé → ni remboursement ni montant retenu.
   */
  const nothingPaidYet = !guestPaidPlatformUi && (isPending || !hostAlreadyReceivedGuestCash);
  const displayRefundAmount = nothingPaidYet ? 0 : finalRefundAmount;
  const finalPenaltyAmount = nothingPaidYet ? 0 : Math.max(0, booking.total_price - deposit.unpaidCash - displayRefundAmount);
  /** Le détail (nuits consommées + frais + commission) n'est affiché que s'il fait exactement le total retenu. */
  const penaltyItemsMatch =
    Math.abs(consumedNightsAmount + cancellationFeeAmount + commissionDeductUi - finalPenaltyAmount) <= 1;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.container}>
          <View style={styles.header}>
            <View style={styles.headerTitleContainer}>
              <Ionicons name="warning-outline" size={24} color="#e67e22" />
              <Text style={styles.title}>Annuler la réservation</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color="#666" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
            {/* Informations de la réservation */}
            <View style={styles.bookingInfo}>
              <Text style={styles.bookingTitle}>{property?.title || 'Propriété'}</Text>
              <View style={styles.bookingDetails}>
                <Text style={styles.bookingDetailText}>
                  Arrivée : {new Date(booking.check_in_date).toLocaleDateString('fr-FR')}
                </Text>
                <Text style={styles.bookingDetailText}>
                  Prix total : {formatPrice(booking.total_price)}
                </Text>
                <Text style={styles.bookingDetailText}>
                  Politique : {getPolicyLabel(cancellationPolicy)}
                </Text>
              </View>
            </View>

            {cancellationInfo.calculationDetailLines && cancellationInfo.calculationDetailLines.length > 0 && (
              <View style={styles.breakdownSection}>
                <Text style={styles.breakdownTitle}>Composition du montant payé</Text>
                <Text style={styles.breakdownSubtitle}>
                  Montants alignés sur votre réservation actuelle (réduction, frais de ménage, etc.).
                </Text>
                <View style={styles.breakdownContent}>
                  {cancellationInfo.calculationDetailLines.map((line, i) => (
                    <View key={`calc-line-${i}`} style={styles.breakdownRow}>
                      <Text style={styles.breakdownLabel}>{line.label}</Text>
                      <Text style={styles.breakdownValue}>{line.value}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Alerte de remboursement */}
            {nothingPaidYet ? (
              <View style={[styles.alert, styles.alertSuccess]}>
                <Ionicons name="cash-outline" size={20} color="#4CAF50" />
                <View style={styles.alertContent}>
                  <Text style={styles.alertTitle}>Aucun paiement effectué</Text>
                  <Text style={styles.alertText}>
                    Paiement prévu en espèces ou par virement à l'arrivée : vous n'avez encore rien payé. L'annulation est sans frais et sans remboursement.
                  </Text>
                </View>
              </View>
            ) : isPending ? (
              <View style={[styles.alert, styles.alertInfo]}>
                <Ionicons name="time-outline" size={20} color="#2196F3" />
                <View style={styles.alertContent}>
                  <Text style={styles.alertTitle}>Réservation en attente</Text>
                  <Text style={styles.alertText}>Aucune pénalité applicable. Remboursement intégral.</Text>
                </View>
              </View>
            ) : isInProgress ? (
              <View style={[styles.alert, styles.alertWarning]}>
                <Ionicons name="calendar-outline" size={20} color="#e67e22" />
                <View style={styles.alertContent}>
                  <Text style={styles.alertTitle}>Réservation en cours</Text>
                  <Text style={styles.alertText}>
                    Remboursement selon la politique "{getPolicyLabel(cancellationPolicy)}" : part des nuitées restantes (voir montant ci-dessous).
                  </Text>
                </View>
              </View>
            ) : finalPenaltyAmount > 0 ? (
              <View style={[styles.alert, styles.alertWarning]}>
                <Ionicons name="alert-circle-outline" size={20} color="#e67e22" />
                <View style={styles.alertContent}>
                  <Text style={styles.alertTitle}>Montant retenu</Text>
                  <Text style={styles.alertText}>
                    Remboursement partiel selon la politique "{getPolicyLabel(cancellationPolicy)}"
                  </Text>
                  <Text style={styles.alertAmount}>
                    Nuit(s) consommée(s) + Frais d'annulation : {formatPrice(finalPenaltyAmount)}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={[styles.alert, styles.alertSuccess]}>
                <Ionicons name="checkmark-circle-outline" size={20} color="#4CAF50" />
                <View style={styles.alertContent}>
                  <Text style={styles.alertTitle}>Annulation gratuite</Text>
                  <Text style={styles.alertText}>
                    Remboursement intégral selon la politique "{getPolicyLabel(cancellationPolicy)}"
                  </Text>
                </View>
              </View>
            )}

            {/* Détails financiers */}
            <View style={styles.financialDetails}>
              <View style={styles.financialRow}>
                <Text style={styles.financialLabel}>Prix total de la réservation :</Text>
                <Text style={styles.financialValue}>{formatPrice(booking.total_price)}</Text>
              </View>
              {nothingPaidYet && (
                <View style={styles.financialRow}>
                  <Text style={styles.financialLabel}>Déjà payé :</Text>
                  <Text style={styles.financialValue}>{formatPrice(0)}</Text>
                </View>
              )}
              
              {finalPenaltyAmount > 0 && (
                penaltyItemsMatch && (consumedNightsAmount > 0 || cancellationFeeAmount > 0 || commissionDeductUi > 0) ? (
                  <>
                    {consumedNightsAmount > 0 && (
                      <View style={styles.financialRow}>
                        <Text style={[styles.financialLabel, styles.penaltyLabel]}>
                          Nuit(s) consommée(s) :
                        </Text>
                        <Text style={[styles.financialValue, styles.penaltyValue]}>
                          -{formatPrice(consumedNightsAmount)}
                        </Text>
                      </View>
                    )}
                    {cancellationFeeAmount > 0 && (
                      <View style={styles.financialRow}>
                        <Text style={[styles.financialLabel, styles.penaltyLabel]}>
                          Frais d'annulation :
                        </Text>
                        <Text style={[styles.financialValue, styles.penaltyValue]}>
                          -{formatPrice(cancellationFeeAmount)}
                        </Text>
                      </View>
                    )}
                    {commissionDeductUi > 0 && (
                      <View style={styles.financialRow}>
                        <Text style={[styles.financialLabel, styles.penaltyLabel]}>
                          Commission AkwaHome déjà réglée :
                        </Text>
                        <Text style={[styles.financialValue, styles.penaltyValue]}>
                          -{formatPrice(commissionDeductUi)}
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <View style={styles.financialRow}>
                    <Text style={[styles.financialLabel, styles.penaltyLabel]}>
                      Montant non remboursé :
                    </Text>
                    <Text style={[styles.financialValue, styles.penaltyValue]}>
                      -{formatPrice(finalPenaltyAmount)}
                    </Text>
                  </View>
                )
              )}
              
              <View style={[styles.financialRow, styles.refundRow]}>
                <Text style={styles.refundLabel}>Remboursement :</Text>
                <Text style={styles.refundValue}>{formatPrice(displayRefundAmount)}</Text>
              </View>
            </View>

            {/* Détail transparent du calcul */}
            {cancellationInfo.breakdown && !nothingPaidYet && (
              <View style={styles.breakdownSection}>
                <Text style={styles.breakdownTitle}>Détail du calcul</Text>
                <View style={styles.breakdownContent}>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Nombre total de nuits</Text>
                    <Text style={styles.breakdownValue}>{cancellationInfo.breakdown.totalNights}</Text>
                  </View>
                  {cancellationInfo.breakdown.nightsElapsed != null && (
                    <View style={styles.breakdownRow}>
                      <Text style={styles.breakdownLabel}>Nuitées consommées</Text>
                      <Text style={styles.breakdownValue}>{cancellationInfo.breakdown.nightsElapsed}</Text>
                    </View>
                  )}
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Nuitées restantes</Text>
                    <Text style={styles.breakdownValue}>{cancellationInfo.breakdown.remainingNights}</Text>
                  </View>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Prix par nuit (base calcul)</Text>
                    <Text style={styles.breakdownValue}>{formatPrice(cancellationInfo.breakdown.pricePerNightUsed)}</Text>
                  </View>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Montant nuitées restantes</Text>
                    <Text style={styles.breakdownValue}>{formatPrice(cancellationInfo.breakdown.remainingNightsAmount)}</Text>
                  </View>
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownLabel}>Taux remboursement</Text>
                    <Text style={styles.breakdownValue}>{cancellationInfo.breakdown.refundRatePercent}%</Text>
                  </View>
                  <View style={[styles.breakdownRow, styles.breakdownRule]}>
                    <Text style={styles.breakdownRuleText}>{cancellationInfo.breakdown.appliedRule}</Text>
                  </View>
                </View>
              </View>
            )}

            {!nothingPaidYet && cancellationInfo.refundTransparencyLines && cancellationInfo.refundTransparencyLines.length > 0 && (
              <View style={styles.breakdownSection}>
                <Text style={styles.breakdownTitle}>Comment le montant remboursé est obtenu</Text>
                <Text style={styles.breakdownSubtitle}>
                  Récapitulatif (voyageur). Si l’hôte a déjà été payé par la plateforme, il réglera sa part dans l’onglet Remboursements, au prorata de son net perçu.
                </Text>
                <View style={styles.breakdownContent}>
                  {cancellationInfo.refundTransparencyLines.map((line, idx) => (
                    <View style={styles.breakdownRow} key={`tl-${idx}`}>
                      <Text style={styles.breakdownLabel}>{line.label}</Text>
                      <Text style={[styles.breakdownValue, { flex: 1.2, textAlign: 'right' }]}>{line.value}</Text>
                    </View>
                  ))}
                  {commissionDeductUi > 0 && (
                    <>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Commission AkwaHome déjà réglée (déduite)</Text>
                        <Text style={[styles.breakdownValue, { flex: 1.2, textAlign: 'right' }]}>-{formatPrice(commissionDeductUi)}</Text>
                      </View>
                      <View style={styles.breakdownRow}>
                        <Text style={styles.breakdownLabel}>Remboursement final</Text>
                        <Text style={[styles.breakdownValue, { flex: 1.2, textAlign: 'right' }]}>{formatPrice(displayRefundAmount)}</Text>
                      </View>
                    </>
                  )}
                </View>
              </View>
            )}

            {/* Comment le remboursement va se passer - en rouge (seulement si remboursement > 0) */}
            {displayRefundAmount > 0 && (
              <View style={[styles.alert, styles.alertRefundProcess]}>
                <Ionicons name="information-circle" size={20} color="#c62828" />
                <View style={styles.alertContent}>
                  <Text style={styles.alertRefundProcessTitle}>Comment le remboursement va se passer</Text>
                  <Text style={styles.alertRefundProcessText}>
                    {guestPaidPlatformUi
                      ? `Le montant de ${formatPrice(displayRefundAmount)} sera remboursé sur votre moyen de paiement initial sous 72 heures ouvrées.`
                      : hostAlreadyReceivedGuestCash
                        ? `Vous avez payé en espèces ou par virement : l'hôte doit vous rembourser directement ${formatPrice(displayRefundAmount)}. La plateforme ne traite pas ce remboursement.`
                        : `Paiement prévu en espèces ou par virement à l'arrivée : avant le jour du check-in, l'argent n'a en principe pas encore été remis à l'hôte — aucun remboursement n'est dû tant que vous n'avez pas remis l'argent à l'hôte.`}
                  </Text>
                </View>
              </View>
            )}
            {/* Description de la politique - utilise la politique réelle de la propriété */}
            <View style={styles.policySection}>
              <Text style={styles.policyTitle}>Politique d'annulation</Text>
              <Text style={styles.policyText}>
                {getCancellationPolicyLabel(cancellationPolicy, 'property', t)}:{' '}
                {getCancellationPolicyText(cancellationPolicy ?? undefined, 'property', t)}
              </Text>
            </View>

            {/* Raison de l'annulation */}
            <View style={styles.reasonSection}>
              <Text style={styles.reasonLabel}>Cause de l'annulation *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.reasonsScroll}>
                {cancellationReasons.map((reasonOption) => (
                  <TouchableOpacity
                    key={reasonOption.value}
                    style={[
                      styles.reasonChip,
                      selectedReason === reasonOption.value && styles.reasonChipSelected
                    ]}
                    onPress={() => setSelectedReason(reasonOption.value)}
                  >
                    <Text style={[
                      styles.reasonChipText,
                      selectedReason === reasonOption.value && styles.reasonChipTextSelected
                    ]}>
                      {reasonOption.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              
              <Text style={styles.reasonLabel}>Détails (optionnel)</Text>
              <TextInput
                style={styles.reasonInput}
                placeholder="Expliquez davantage votre raison d'annulation..."
                value={reason}
                onChangeText={setReason}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
              />
            </View>
          </ScrollView>

          {/* Footer avec boutons */}
          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.button, styles.cancelButton]}
              onPress={onClose}
              disabled={loading || isConfirming}
            >
              <Text style={styles.cancelButtonText}>Annuler</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.button,
                styles.confirmButton,
                (!selectedReason || loading || isConfirming) && styles.confirmButtonDisabled,
              ]}
              onPress={handleCancel}
              disabled={!selectedReason || loading || isConfirming}
            >
              {loading || isConfirming ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.confirmButtonText}>Confirmer l'annulation</Text>
              )}
            </TouchableOpacity>
          </View>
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
  container: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  closeButton: {
    padding: 5,
  },
  content: {
    padding: 20,
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 14,
    color: '#666',
  },
  bookingInfo: {
    backgroundColor: '#f5f5f5',
    padding: 15,
    borderRadius: 10,
    marginBottom: 15,
  },
  bookingTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  bookingDetails: {
    gap: 5,
  },
  bookingDetailText: {
    fontSize: 14,
    color: '#666',
  },
  policyDescription: {
    fontSize: 12,
    color: '#666',
    marginTop: 8,
    fontStyle: 'italic',
  },
  alert: {
    flexDirection: 'row',
    padding: 15,
    borderRadius: 10,
    marginBottom: 15,
    gap: 12,
  },
  alertInfo: {
    backgroundColor: '#E3F2FD',
    borderLeftWidth: 4,
    borderLeftColor: '#2196F3',
  },
  alertWarning: {
    backgroundColor: '#FFF3E0',
    borderLeftWidth: 4,
    borderLeftColor: '#e67e22',
  },
  alertSuccess: {
    backgroundColor: '#E8F5E9',
    borderLeftWidth: 4,
    borderLeftColor: '#4CAF50',
  },
  alertError: {
    backgroundColor: '#FFEBEE',
    borderLeftWidth: 4,
    borderLeftColor: '#e74c3c',
  },
  alertRefundProcess: {
    backgroundColor: '#FFEBEE',
    borderLeftWidth: 4,
    borderLeftColor: '#c62828',
  },
  alertRefundProcessTitle: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
    color: '#c62828',
  },
  alertRefundProcessText: {
    fontSize: 14,
    color: '#b71c1c',
    lineHeight: 20,
  },
  alertContent: {
    flex: 1,
  },
  alertTitle: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
    color: '#333',
  },
  alertText: {
    fontSize: 14,
    color: '#666',
  },
  alertAmount: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
    color: '#e67e22',
  },
  financialDetails: {
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 10,
    padding: 15,
    marginBottom: 15,
  },
  financialRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  financialLabel: {
    fontSize: 14,
    color: '#666',
  },
  financialValue: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
  },
  penaltyLabel: {
    color: '#e67e22',
  },
  penaltyValue: {
    color: '#e67e22',
  },
  refundRow: {
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    paddingTop: 10,
    marginTop: 5,
    marginBottom: 0,
  },
  refundLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  refundValue: {
    fontSize: 16,
    fontWeight: '600',
    color: '#4CAF50',
  },
  breakdownSection: {
    backgroundColor: '#f8f9fa',
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 10,
    padding: 15,
    marginBottom: 15,
  },
  breakdownTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  breakdownSubtitle: {
    fontSize: 12,
    color: '#666',
    marginTop: -6,
    marginBottom: 10,
    lineHeight: 17,
  },
  breakdownContent: {
    gap: 8,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  breakdownLabel: {
    fontSize: 13,
    color: '#666',
    flex: 1,
  },
  breakdownValue: {
    fontSize: 13,
    fontWeight: '500',
    color: '#333',
  },
  breakdownRule: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  breakdownRuleText: {
    fontSize: 12,
    color: '#555',
    fontStyle: 'italic',
  },
  policySection: {
    backgroundColor: '#f8f9fa',
    padding: 12,
    borderRadius: 8,
    marginBottom: 15,
  },
  policyTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  policyText: {
    fontSize: 12,
    color: '#666',
    lineHeight: 18,
  },
  reasonSection: {
    marginBottom: 15,
  },
  reasonLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: '#333',
    marginBottom: 8,
  },
  reasonsScroll: {
    marginBottom: 12,
  },
  reasonChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f5f5f5',
    borderWidth: 1,
    borderColor: '#e0e0e0',
    marginRight: 8,
  },
  reasonChipSelected: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  reasonChipText: {
    fontSize: 13,
    color: '#666',
  },
  reasonChipTextSelected: {
    color: '#fff',
    fontWeight: '600',
  },
  reasonInput: {
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 20,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  button: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: '#f5f5f5',
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#666',
  },
  closeButtonStyle: {
    backgroundColor: '#f5f5f5',
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  closeButtonText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#666',
  },
  confirmButton: {
    backgroundColor: '#e74c3c',
  },
  confirmButtonDisabled: {
    backgroundColor: '#bdc3c7',
    opacity: 0.8,
  },
  confirmButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
});

export default CancellationDialog;
