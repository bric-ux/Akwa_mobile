import type { NavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from '../types';
import { showSeasonalPopup } from './seasonalPopup';

/** Types de `data.type` alignés avec sendPushToUser côté hooks */
export const PUSH_TYPE_MESSAGE = 'message';
export const PUSH_TYPE_PROPERTY_BOOKING = 'property_booking';
/** Côté hôte : ouvre la gestion des réservations sur la réservation (edge function host-booking-alerts). */
export const PUSH_TYPE_HOST_PROPERTY_BOOKING = 'host_property_booking';
export const PUSH_TYPE_VEHICLE_BOOKING = 'vehicle_booking';
export const PUSH_TYPE_HOTEL_BOOKING = 'hotel_booking';
export const PUSH_TYPE_ADMIN_NEW_BOOKING = 'admin_new_booking';
export const PUSH_TYPE_ADMIN_REFUND = 'admin_refund';
export const PUSH_TYPE_ADMIN_NEW_IDENTITY = 'admin_new_identity';
export const PUSH_TYPE_ADMIN_MODERATION = 'admin_moderation_pending';
export const PUSH_TYPE_MONTHLY_CANDIDATURE = 'monthly_candidature';
export const PUSH_TYPE_ZIP_DAILY = 'zip_daily';
/** Hôte / propriétaire : nouvel avis à lire et à traiter (edge function review-requests). */
export const PUSH_TYPE_REVIEW_RECEIVED = 'review_received';

/**
 * Navigation depuis le tap sur une notification (données Expo dans content.data).
 * Retourne true si une route a été poussée.
 */
export function navigateFromPushData(
  navigationRef: NavigationContainerRef<RootStackParamList> | null,
  raw: Record<string, unknown>
): boolean {
  if (!navigationRef?.isReady()) return false;

  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === null) continue;
    data[k] = typeof v === 'string' ? v : String(v);
  }

  const type = data.type || 'general';

  // Confirmation d'arrivée (edge function arrival-check) : voyageur et hôte.
  if (data.action === 'arrival' && data.bookingId) {
    navigationRef.navigate('ArrivalCheck', { bookingId: data.bookingId });
    return true;
  }
  if (type === 'admin_arrival_check') {
    navigationRef.navigate('AdminArrivals');
    return true;
  }

  // Message de fête (edge function seasonal-push) : la fenêtre animée s'ouvre par-dessus l'écran en cours.
  // Nouvel An : type à part, pour que les versions sans la surprise n'ouvrent pas la fenêtre de Noël.
  if ((type === 'seasonal' || type === 'new_year') && data.campaign) {
    showSeasonalPopup(data.campaign);
    return true;
  }

  // Rappel « mettez à jour votre calendrier » (edge function seasonal-push, audience hôtes) :
  // calendrier du logement s'il n'y en a qu'un, sinon la liste des logements de l'hôte.
  if (type === 'host_calendar') {
    if (data.propertyId) navigationRef.navigate('PropertyCalendar', { propertyId: data.propertyId });
    else navigationRef.navigate('MyProperties');
    return true;
  }

  // Versement envoyé par AkwaHome (edge function payout-paid-notify) : page Versements de l'espace concerné.
  if (type === 'payout_paid') {
    if (data.kind === 'vehicle') navigationRef.navigate('VehicleOwnerSpace', { screen: 'VehicleOwnerPayoutsTab' });
    else if (data.kind === 'hotel') navigationRef.navigate('HotelOwnerSpace', { screen: 'HotelPayoutsTab' });
    else navigationRef.navigate('HostSpace', { screen: 'HostPayoutsTab' });
    return true;
  }

  // Voyage de groupe : message, paiement d'une part, réservation (edge function trip-notify).
  if (type === 'trip' && data.tripId) {
    navigationRef.navigate('Trip', { id: data.tripId });
    return true;
  }

  if (type === PUSH_TYPE_MESSAGE && data.conversationId) {
    navigationRef.navigate('Messaging', {
      conversationId: data.conversationId,
      ...(data.propertyId ? { propertyId: data.propertyId } : {}),
      ...(data.vehicleId ? { vehicleId: data.vehicleId } : {}),
    });
    return true;
  }

  if (type === PUSH_TYPE_REVIEW_RECEIVED) {
    if (data.kind === 'vehicle' && data.vehicleId) {
      navigationRef.navigate('VehicleReviews', { vehicleId: data.vehicleId });
    } else {
      navigationRef.navigate('HostReviews');
    }
    return true;
  }

  // Demande d'avis après le séjour (edge function review-requests) : ouvre le formulaire d'avis.
  // Les anciennes versions ignorent `action` et ouvrent le détail de la réservation.
  if (
    data.action === 'review' &&
    data.bookingId &&
    (type === PUSH_TYPE_PROPERTY_BOOKING || type === PUSH_TYPE_VEHICLE_BOOKING)
  ) {
    navigationRef.navigate('MyBookings', {
      reviewBookingId: data.bookingId,
      reviewKind: type === PUSH_TYPE_VEHICLE_BOOKING ? 'vehicle' : 'property',
    });
    return true;
  }

  if (type === PUSH_TYPE_HOST_PROPERTY_BOOKING && data.bookingId) {
    navigationRef.navigate('HostBookings', { openBookingId: data.bookingId });
    return true;
  }

  if (type === PUSH_TYPE_PROPERTY_BOOKING && data.bookingId) {
    navigationRef.navigate('PropertyBookingDetails', { bookingId: data.bookingId });
    return true;
  }

  // Propriétaire (edge function host-booking-alerts) : gestion des réservations sur la réservation.
  if (type === PUSH_TYPE_VEHICLE_BOOKING && data.bookingId && data.role === 'owner') {
    navigationRef.navigate('HostVehicleBookings', { openBookingId: data.bookingId });
    return true;
  }

  if (type === PUSH_TYPE_VEHICLE_BOOKING && data.bookingId) {
    navigationRef.navigate('VehicleBookingDetails', { bookingId: data.bookingId });
    return true;
  }

  if (type === PUSH_TYPE_HOTEL_BOOKING && data.bookingId) {
    navigationRef.navigate('HotelBookingDetail', {
      bookingId: data.bookingId,
      role: data.role === 'host' ? 'host' : 'guest',
    });
    return true;
  }

  if (type === PUSH_TYPE_MONTHLY_CANDIDATURE && data.screen === 'MyMonthlyRentalCandidatures') {
    navigationRef.navigate('MyMonthlyRentalCandidatures');
    return true;
  }

  if (type === PUSH_TYPE_MONTHLY_CANDIDATURE && data.listingId) {
    navigationRef.navigate('MonthlyRentalCandidatures', { listingId: data.listingId });
    return true;
  }

  // Remboursement à faire (edge function booking-refund-notify). Envoyé avec le type « modération »
  // pour que les anciennes versions ouvrent au moins l'espace admin.
  if (type === PUSH_TYPE_ADMIN_REFUND || data.screen === 'AdminRefunds') {
    navigationRef.navigate(
      'AdminRefunds',
      data.bookingId
        ? { bookingId: data.bookingId, bookingType: data.bookingType === 'vehicle' ? 'vehicle' : 'property' }
        : undefined,
    );
    return true;
  }

  if (type === PUSH_TYPE_ADMIN_NEW_BOOKING && data.bookingId) {
    if (data.bookingType === 'hotel') {
      navigationRef.navigate('AdminHotels');
      return true;
    }
    navigationRef.navigate('AdminBookingManagement', {
      bookingId: data.bookingId,
      bookingType:
        data.bookingType === 'vehicle' || data.bookingType === 'property'
          ? data.bookingType
          : undefined,
    });
    return true;
  }

  // Réponse d'un utilisateur à l'équipe (edge function support-message-notify).
  if (data.screen === 'AdminSupport') {
    if (data.conversationId) navigationRef.navigate('AdminSupportThread', { conversationId: data.conversationId });
    else navigationRef.navigate('AdminSupport');
    return true;
  }

  if (type === PUSH_TYPE_ADMIN_MODERATION) {
    const screen = data.screen || 'Admin';
    if (screen === 'AdminConversations') {
      navigationRef.navigate('AdminConversations', {
        ...(data.conversationId ? { conversationId: data.conversationId } : {}),
        ...(data.tab === 'all' ? { tab: 'all' as const } : {}),
      });
      return true;
    }
    if (screen === 'AdminReports') {
      navigationRef.navigate('AdminReports', {
        ...(data.reportId ? { reportId: data.reportId } : {}),
      });
      return true;
    }
    if (screen === 'AdminMonthlyRental') {
      navigationRef.navigate('AdminMonthlyRental');
      return true;
    }
    if (screen === 'AdminHotels') {
      navigationRef.navigate('AdminHotels');
      return true;
    }
    if (screen === 'AdminVehicles') {
      navigationRef.navigate('AdminVehicles');
      return true;
    }
    navigationRef.navigate('Admin');
    return true;
  }

  if (type === PUSH_TYPE_ADMIN_NEW_IDENTITY) {
    navigationRef.navigate('AdminIdentityDocuments', {
      ...(data.documentId ? { documentId: data.documentId } : {}),
      ...(data.userId ? { userId: data.userId } : {}),
    });
    return true;
  }

  // Transfert d'un logement à un co-hôte : la proposition s'affiche en haut de « Mes propriétés ».
  if (data.transfer_id) {
    navigationRef.navigate('MyProperties');
    return true;
  }

  if (type === PUSH_TYPE_ZIP_DAILY || data.screen === 'ZipGame') {
    navigationRef.navigate('ZipGame');
    return true;
  }

  return false;
}

/** Âge d’une notification Expo (date parfois en s, parfois en ms selon la plateforme). */
export function getNotificationAgeMs(notification: { date?: number }): number {
  const d = notification.date;
  if (d == null || !Number.isFinite(d)) return Number.POSITIVE_INFINITY;
  const ms = d < 1e12 ? d * 1000 : d;
  return Date.now() - ms;
}
