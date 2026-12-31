// Types principaux pour l'application AkwaHome

export interface User {
  id: string;
  email: string;
  user_metadata?: {
    first_name?: string;
    last_name?: string;
  };
}

export interface CategorizedPhoto {
  id: string;
  url: string;
  category: 'chambre' | 'salle_de_bain' | 'cuisine' | 'jardin' | 'salon' | 'exterieur' | 'terrasse' | 'balcon' | 'salle_a_manger' | 'cave' | 'toilette' | 'buanderie' | 'wc' | 'piscine' | 'autre';
  display_order: number | null;
  created_at: string | null;
  is_main?: boolean;
  isMain?: boolean; // Alias pour compatibilité
}

export interface Property {
  id: string;
  title: string;
  /** Optional English title (DB column title_en) */
  title_en?: string | null;
  description: string | null;
  description_en?: string | null;
  house_rules_en?: string | null;
  host_guide_en?: string | null;
  /** URL HTTPS (Matterport, Kuula, etc.) affichée comme visite virtuelle sur la fiche. */
  virtual_tour_url?: string | null;
  location: string | {
    id: string;
    name: string;
    type: 'country' | 'region' | 'city' | 'commune' | 'neighborhood';
    latitude?: number;
    longitude?: number;
    parent_id?: string;
  } | undefined;
  price_per_night: number;
  /** Prix nuit résolu (tarif dynamique si période active), rempli côté liste Explore/Recherche — évite N requêtes par carte */
  dynamic_price_today?: number;
  images: string[]; // Gardé pour compatibilité avec l'ancien système
  photos?: CategorizedPhoto[]; // Nouveau système de photos catégorisées
  rating?: number;
  review_count?: number;
  amenities?: Amenity[];
  custom_amenities?: string[]; // Équipements personnalisés ajoutés par l'hôte
  host_id: string;
  created_at: string;
  updated_at: string;
  location_id?: string;
  /** Libellé précis affiché (quartier OSM, etc.) — indépendant du catalogue locations */
  location_label?: string | null;
  location?: {
    id: string;
    name: string;
    type: 'country' | 'region' | 'city' | 'commune' | 'neighborhood';
    latitude?: number;
    longitude?: number;
    parent_id?: string;
  };
  // Garder pour compatibilité avec l'ancien code
  cities?: {
    id: string;
    name: string;
    region: string;
    latitude?: number;
    longitude?: number;
  };
  neighborhoods?: {
    id: string;
    name: string;
    commune: string;
    latitude?: number;
    longitude?: number;
  };
  latitude?: number;
  longitude?: number;
  distance?: number; // Distance en km depuis le centre de recherche (si recherche par rayon)
  max_guests?: number;
  bedrooms?: number;
  bathrooms?: number;
  property_type?: string;
  cleaning_fee?: number;
  free_cleaning_min_days?: number;
  service_fee?: number;
  taxes?: number;
  is_hidden?: boolean;
  /** Masquer uniquement sur l’accueil (Explorer/Home), sans impacter la recherche. */
  hide_from_home?: boolean;
  /** Dernière mise en avant sur l’accueil (tri DESC par ville). */
  home_featured_at?: string | null;
  /** Annonce publiée (visible voyageur si true et non masquée admin) */
  is_active?: boolean;
  /** Mis par l’admin : l’hôte ne peut pas remettre is_active à true seul */
  hidden_by_admin?: boolean;
  auto_booking?: boolean;
  minimum_nights?: number;
  discount_enabled?: boolean;
  discount_min_nights?: number;
  discount_percentage?: number;
  long_stay_discount_enabled?: boolean;
  long_stay_discount_min_nights?: number;
  long_stay_discount_percentage?: number;
  allow_partial_payment?: boolean;
  check_in_time?: string;
  check_out_time?: string;
  house_rules?: string;
  cancellation_policy?: string | null;
  smoking_allowed?: boolean;
  vaping_allowed?: boolean;
  events_allowed?: boolean;
  reviews?: {
    rating: number;
    comment: string | null;
    created_at: string;
    reviewer_id: string;
    profiles?: {
      first_name: string;
    };
  }[];
  // Location mensuelle (optionnel, n'impacte pas le court séjour)
  is_monthly_rental?: boolean;
  monthly_rent_price?: number | null;
  rental_type?: 'short_term' | 'monthly' | null;
  security_deposit?: number | null;
  minimum_duration_months?: number | null;
  charges_included?: boolean | null;
}

export interface Amenity {
  id: string;
  name: string;
  icon: string | null;
  category: string;
  created_at: string;
}

export interface Conversation {
  id: string;
  property_id?: string;
  vehicle_id?: string;
  monthly_rental_listing_id?: string;
  guest_id: string;
  host_id: string;
  kind?: 'listing' | 'admin_support';
  created_at: string;
  updated_at: string;
  title?: string;
  last_message?: Message;
  unread_count?: number;
  property?: {
    id: string;
    title: string;
    images: string[];
  };
  vehicle?: {
    id: string;
    brand: string;
    model: string;
    year?: number;
    images?: string[];
  };
  monthly_rental_listing?: {
    id: string;
    title: string;
    images?: string[];
  };
  host_profile?: {
    first_name: string;
    last_name: string;
    avatar_url: string;
  };
  guest_profile?: {
    first_name: string;
    last_name: string;
    avatar_url: string;
  };
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  message: string;
  created_at: string;
  sender_name?: string;
  message_type?: 'text' | 'image' | 'file' | 'system' | 'video' | 'listing';
  metadata?: Record<string, unknown> | null;
  file_url?: string;
  file_name?: string;
  file_size?: number;
  read_at?: string;
  is_edited?: boolean;
  edited_at?: string;
}

export interface Booking {
  id: string;
  property_id: string;
  user_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  total_price: number;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  created_at: string;
  updated_at: string;
}

export interface SearchFilters {
  city?: string;
  guests?: number;
  adults?: number;
  children?: number;
  babies?: number;
  priceMin?: number;
  priceMax?: number;
  /** Minimum de chambres (filtre « au moins N ») */
  bedrooms?: number;
  propertyType?: 'apartment' | 'house' | 'villa' | 'eco_lodge' | 'other';
  checkIn?: string;
  checkOut?: string;
  wifi?: boolean;
  parking?: boolean;
  pool?: boolean;
  airConditioning?: boolean;
  amenities?: string[]; // Liste des noms d'équipements sélectionnés
  // Recherche par rayon
  centerLat?: number; // Latitude du centre de recherche
  centerLng?: number; // Longitude du centre de recherche
  radiusKm?: number; // Rayon de recherche en kilomètres
  // Tri des résultats
  sortBy?: 'popular' | 'price_asc' | 'price_desc' | 'rating_desc' | 'recent' | '';
  // Type de logement
  rentalType?: 'short_term' | 'monthly' | 'hotel' | 'all';
  /** Hôtel : étoiles minimum */
  starRating?: number;
  /** Bail longue durée : meublé / non meublé */
  isFurnished?: boolean;
}

// Types de navigation
export type RootStackParamList = {
  Home: undefined;
  GroupPayment: { code: string };
  HostSpace: { screen?: keyof HostTabParamList } | undefined; // Navigation hôte avec onglets
  VehicleOwnerSpace: { screen?: keyof VehicleOwnerTabParamList } | undefined; // Navigation propriétaire de véhicule avec onglets
  MonthlyRentalOwnerSpace: { screen?: keyof MonthlyRentalTabParamList } | undefined; // Mode bail longue durée (gérer annonces + candidatures)
  HotelOwnerSpace: { screen?: keyof HotelOwnerTabParamList } | undefined; // Mode hôtel
  Auth: {
    returnTo?: string;
    returnParams?: Record<string, unknown>;
    /** Onglet initial : connexion (défaut) ou inscription */
    mode?: 'login' | 'signup';
  };
  EmailVerification: { email: string; firstName: string };
  Search: {
    destination?: string;
    initialRentalType?: 'short_term' | 'monthly' | 'hotel' | 'all';
    /** Affiche directement les logements de la destination (avec initialRentalType : 'short_term'). */
    autoSearch?: boolean;
    /** @deprecated utiliser initialRentalType */
    rentalType?: 'short_term' | 'monthly' | 'hotel';
  };
  HotelEstablishmentDetail: {
    establishmentId: string;
    roomTypeId?: string;
    checkIn?: string;
    checkOut?: string;
    guests?: number;
  };
  HotelBookingDetail: {
    bookingId: string;
    role: 'guest' | 'host';
  };
  PropertyDetails: { 
    propertyId: string;
    checkIn?: string;
    checkOut?: string;
    adults?: number;
    children?: number;
    babies?: number;
    /** Rouvrir la modale de réservation après connexion */
    openBookingModal?: boolean;
    /** Le Plan : voiture avec chauffeur à présélectionner dans la réservation */
    planVehicleId?: string;
    /** « Monte ton Plan » : ouvrir la réservation en cagnotte partagée à N */
    planShares?: number;
    /** Plan partagé (code à 4 chiffres) d'où vient la réservation */
    planShareCode?: string;
    trip?: { id: string; members: { user_id: string; first_name: string }[] };
  };
  PlanBuilder:
    | {
        /** Recherche lancée depuis un voyage de groupe : les Plans y sont proposés. */
        tripId?: string;
        cityId?: string;
        placeName?: string;
        checkIn?: string;
        checkOut?: string;
        guests?: number;
        budget?: number;
      }
    | undefined;
  PlanShare: { code?: string; join?: boolean };
  Trips:
    | {
        create?: boolean;
        prefill?: { cityId?: string; placeName?: string; checkIn?: string; checkOut?: string; guests?: number; budget?: number };
        /** Voyage créé depuis une fiche : l'annonce entre dans la sélection. */
        propertyId?: string;
        vehicleId?: string;
      }
    | undefined;
  Trip: { id: string; invite?: boolean; tab?: 'chat' | 'selection' | 'sejour' };
  Booking: { propertyId: string };
  MonthlyRentalListingDetail: { listingId: string }; // Détail annonce en bail longue durée (voyageur)
  MonthlyRentalApply: { listingId: string; listingTitle: string };
  MyMonthlyRentalCandidatures: undefined;
  HostProfile: {
    hostId: string;
    propertyOnly?: boolean;
    showListings?: boolean;
    listingsTab?: 'properties' | 'vehicles';
    profileContext?: 'host' | 'vehicle';
    /** true si l'utilisateur arrive depuis une fiche logement/véhicule (pas un lien partagé) */
    returnFromInternal?: boolean;
  };
  /** openBookingId : ouvre directement la réservation (notification / lien SMS). */
  HostBookings: { openBookingId?: string } | undefined;
  HostReviews: undefined;
  Settings: undefined;
  HelpAssistant: undefined;
  ZipGame: undefined;
  ZipLeaderboard: undefined;
  GameHub: undefined;
  MotAMot: undefined;
  GameLeaderboard: undefined;
  MatchPrediction: undefined;
  EditProfile: undefined;
  BecomeHost: undefined;
  /** Choix du type de bien : résidence, véhicule, hôtel, bail longue durée */
  AddListingChoice: undefined;
  AddHotelEstablishment: { establishmentId?: string } | undefined;
  ManageHotelRoomTypes: { establishmentId: string; establishmentTitle?: string };
  /** Assistant IA (questions / réponses) — réservé usage futur */
  HostOnboardingAssistant: undefined;
  MyHostApplications: undefined;
  ApplicationDetails: { applicationId: string };
  MyProperties: undefined;
  HostPaymentInfo: undefined;
  HostStats: undefined;
  HostSubscription: undefined; // Abonnement pour poster des annonces location mensuelle
  MyMonthlyRentalListings: undefined; // Mes bails longue durée (table séparée)
  AddMonthlyRentalListing: undefined;
  EditMonthlyRentalListing: { listingId: string };
  MonthlyRentalCandidatures: { listingId: string }; // Candidatures sur un logement
  GuestReferral: undefined; // Système de parrainage pour les voyageurs
  Admin: undefined;
  AdminApplications: undefined;
  AdminProperties: undefined;
  AdminStats: undefined;
  AdminUsers: undefined;
  AdminIdentityDocuments: { documentId?: string; userId?: string } | undefined;
  AdminHostPaymentInfo: undefined;
  AdminNotifications: undefined;
  AdminProfileShare: undefined;
  AdminPushNotifications: undefined;
  AdminCommissionNotice: undefined;
  AdminReviews: undefined;
  AdminVehicles: undefined;
  AdminPenalties: undefined;
  AdminRefunds: { bookingId?: string; bookingType?: 'property' | 'vehicle' } | undefined;
  AdminSupport: undefined;
  AdminSupportThread: { conversationId?: string; userId?: string } | undefined;
  AdminRevenue: undefined;
  AdminBookingCalculationTest: undefined;
  AdminBookingManagement: { bookingId?: string; bookingType?: 'property' | 'vehicle' } | undefined;
  AdminBookingStatusList: {
    service: 'residences' | 'vehicles' | 'hotels';
    status: 'pending' | 'confirmed' | 'in_progress' | 'cancelled' | 'completed';
  };
  AdminCommissionPaymentTest: undefined;
  AdminWaveTest: undefined;
  AdminMonthlyRental: undefined;
  AdminHotels: undefined;
  AdminMediaLibrary: undefined;
  AdminFeatureFlags: undefined;
  AdminConversations: { conversationId?: string; tab?: 'all' | 'flagged' } | undefined;
  AdminArrivals: undefined;
  ArrivalCheck: { bookingId: string };
  AdminReports: { reportId?: string } | undefined;
  AdminPromoCampaigns: undefined;
  EditProperty: { propertyId: string };
  PropertyCalendar: { propertyId: string };
  PropertyManagement: { propertyId: string }; // Gestion de propriété avec photos et options
  PropertyPricing: { propertyId: string }; // Tarification
  PropertyRules: { propertyId: string }; // Règlement intérieur
  PropertyReviews: { propertyId: string }; // Avis pour une propriété spécifique
  ModeTransition: {
    targetMode?: 'host' | 'traveler' | 'vehicle' | 'monthly_rental' | 'hotel';
    targetPath?: string;
    fromMode?: 'host' | 'traveler' | 'vehicle' | 'monthly_rental' | 'hotel';
  };
  /** reviewBookingId : ouvre le formulaire d'avis (push « Donner mon avis » de review-requests). */
  MyBookings: { reviewBookingId?: string; reviewKind?: 'property' | 'vehicle' } | undefined;
  MyGuestReviews: undefined;
  MyVehicleRenterReviews: undefined;
  PropertyBookingDetails: { bookingId: string };
  VehicleBookingDetails: { bookingId: string };
  Favorites: undefined;
  Profile: undefined;
  Messaging: { conversationId?: string; propertyId?: string; vehicleId?: string } | undefined;
  MessagingDebug: undefined;
  Conciergerie: undefined;
  Vehicles: undefined;
  VehicleDetails: { vehicleId: string };
  VehicleBooking: {
    vehicleId: string;
    /** Voyage de groupe : dates du voyage et cagnotte prête (une part par membre). */
    trip?: { id: string; members: { user_id: string; first_name: string }[] };
    startDateTime?: string;
    endDateTime?: string;
  };
  AddVehicle: undefined;
  MyVehicles: undefined;
  MyVehicleBookings: undefined;
  EditVehicle: { vehicleId: string };
  VehicleManagement: { vehicleId: string };
  VehicleCalendar: { vehicleId: string };
  VehiclePricing: { vehicleId: string };
  VehicleReviews: { vehicleId: string };
  HostVehicleBookings: { vehicleId?: string; openBookingId?: string } | undefined;
  Penalties: { initialTab?: 'penalties' | 'commissions' } | undefined;
  DeclareDispute: undefined;
  AdminReferralPayouts: undefined;
};

export type TabParamList = {
  HomeTab: undefined;
  MessagingTab: { conversationId?: string; propertyId?: string; vehicleId?: string };
  BookingsTab: undefined;
  FavoritesTab: undefined;
  ProfileTab: undefined;
};

export type HostTabParamList = {
  HostPropertiesTab: undefined;
  HostBookingsTab: undefined;
  HostMessagingTab: { conversationId?: string };
  HostStatsTab: undefined;
  HostPayoutsTab: undefined;
  HostProfileTab: undefined;
};

export type VehicleTabParamList = {
  VehiclesTab: undefined;
  VehicleBookingsTab: undefined;
  VehicleMessagingTab: { conversationId?: string };
  VehicleFavoritesTab: undefined;
  VehicleProfileTab: undefined;
};

export type VehicleOwnerTabParamList = {
  VehicleOwnerVehiclesTab: undefined;
  VehicleOwnerBookingsTab: undefined;
  VehicleOwnerMessagingTab: { conversationId?: string };
  VehicleOwnerStatsTab: undefined;
  VehicleOwnerPayoutsTab: undefined;
  VehicleOwnerProfileTab: undefined;
};

export type MonthlyRentalTabParamList = {
  MonthlyRentalListingsTab: undefined;   // Mes logements
  MonthlyRentalCandidaturesTab: undefined; // Candidatures (toutes)
  MonthlyRentalMessagesTab: undefined;   // Messages
  MonthlyRentalStatsTab: undefined;     // Statistiques (vues, candidatures)
  MonthlyRentalProfileTab: undefined;   // Mon compte
};

export type HotelOwnerTabParamList = {
  HotelEstablishmentsTab: undefined;
  HotelBookingsTab: undefined;
  HotelPayoutsTab: undefined;
  HotelMessagesTab: undefined;
  HotelProfileTab: undefined;
};

export interface AuthContextType {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, userData: any) => Promise<void>;
  signOut: () => Promise<void>;
}

// Types pour les véhicules
export type VehicleType = 'car' | 'suv' | 'van' | 'truck' | 'motorcycle' | 'scooter' | 'bicycle' | 'other';
export type VehicleBookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';
export type TransmissionType = 'manual' | 'automatic';
export type FuelType = 'essence' | 'diesel' | 'electric' | 'hybrid';

export interface Vehicle {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  vehicle_type: VehicleType;
  brand: string;
  model: string;
  year: number;
  plate_number: string | null;
  seats: number;
  transmission: TransmissionType | null;
  fuel_type: FuelType | null;
  mileage: number | null;
  location_id: string | null;
  location?: {
    id: string;
    name: string;
    type: 'country' | 'region' | 'city' | 'commune' | 'neighborhood';
    latitude?: number;
    longitude?: number;
    parent_id?: string;
  };
  price_per_day: number;
  price_per_week: number | null;
  price_per_month: number | null;
  price_per_hour?: number | null;
  hourly_rental_enabled?: boolean;
  minimum_rental_hours?: number;
  security_deposit: number;
  is_active: boolean;
  is_featured: boolean;
  minimum_rental_days: number;
  images: string[];
  documents: string[];
  rating: number;
  review_count: number;
  features: string[];
  rules: string[];
  cancellation_policy?: string | null;
  auto_booking?: boolean;
  allow_out_of_town?: boolean;
  out_of_town_mileage_limit?: number | null;
  out_of_town_price_type?: 'per_day' | 'per_hour' | null;
  out_of_town_price?: number | null;
  created_at: string;
  updated_at: string;
  photos?: VehiclePhoto[];
  is_approved?: boolean;
  approval_status?: 'pending' | 'approved' | 'rejected';
  admin_notes?: string;
  approved_by?: string;
  approved_at?: string;
  owner?: {
    user_id: string;
    first_name?: string;
    last_name?: string;
    avatar_url?: string;
    identity_verified?: boolean;
    city?: string;
    country?: string;
    bio?: string;
  };
}

export interface VehiclePhoto {
  id: string;
  vehicle_id: string;
  url: string;
  category: 'exterior' | 'interior' | 'engine' | 'documents' | 'other' | 'video';
  is_main: boolean;
  display_order: number;
  created_at: string;
}

// Location mensuelle (bail longue durée) - tables séparées, pas mélangées avec properties
export type MonthlyRentalListingStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'archived';
export type MonthlyRentalCandidatureStatus =
  | 'sent'
  | 'viewed'
  | 'accepted'
  | 'rejected'
  | 'visit_authorized'
  | 'docs_requested';
export type MonthlyRentalPaymentStatus = 'pending' | 'completed' | 'failed' | 'refunded';

export interface MonthlyRentalListing {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  location: string;
  location_id: string | null;
  latitude?: number | null;
  longitude?: number | null;
  property_type: string | null;
  surface_m2: number;
  number_of_rooms: number;
  bedrooms: number;
  bathrooms: number;
  toilets: number | null;
  is_furnished: boolean;
  monthly_rent_price: number;
  security_deposit: number | null;
  /** Nombre de mois de caution (ex. 2) */
  deposit_months?: number | null;
  /** Nombre de mois d’avance de loyer */
  advance_months?: number | null;
  minimum_duration_months: number | null;
  charges_included: boolean;
  address_details: string | null;
  images: string[];
  categorized_photos: unknown;
  amenities: string[];
  /** Documents exigés pour postuler (ids : cni, fiche_paie, …) */
  required_documents?: string[];
  status: MonthlyRentalListingStatus;
  /** Masqué du catalogue public par un administrateur */
  hidden_by_admin?: boolean;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  admin_notes: string | null;
  view_count?: number;
  created_at: string;
  updated_at: string;
}

export interface MonthlyRentalListingPayment {
  id: string;
  owner_id: string;
  listing_id: string;
  amount_fcfa: number;
  status: MonthlyRentalPaymentStatus;
  paid_at: string | null;
  external_id: string | null;
  created_at: string;
}

export interface MonthlyRentalCandidature {
  id: string;
  listing_id: string;
  tenant_id: string;
  conversation_id: string | null;
  snapshot: Record<string, unknown>;
  full_name: string;
  email: string;
  phone: string;
  message: string | null;
  desired_move_in_date: string | null;
  duration_months: number | null;
  status: MonthlyRentalCandidatureStatus;
  /** Pièces jointes : [{ type, url, name }] */
  application_documents?: { type: string; url: string; name: string }[];
  requested_documents?: string[];
  visit_authorized_at?: string | null;
  docs_requested_at?: string | null;
  viewed_at: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  listing?: MonthlyRentalListing;
}

export type RentalType = 'daily' | 'hourly';

export interface VehicleBooking {
  id: string;
  vehicle_id: string;
  renter_id: string;
  rental_type?: RentalType;
  start_date: string;
  end_date: string;
  start_datetime?: string | null;
  end_datetime?: string | null;
  rental_days: number;
  rental_hours?: number | null;
  daily_rate: number;
  hourly_rate?: number | null;
  total_price: number;
  security_deposit: number;
  status: VehicleBookingStatus;
  pickup_location: string | null;
  dropoff_location: string | null;
  message_to_owner: string | null;
  special_requests: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  cancellation_penalty: number;
  discount_applied?: boolean;
  discount_amount?: number;
  original_total?: number;
  is_out_of_town_rental?: boolean;
  created_at: string;
  updated_at: string;
  vehicle?: Vehicle;
  renter?: {
    user_id: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    avatar_url?: string | null;
  };
}

export interface VehicleReview {
  id: string;
  vehicle_id: string;
  booking_id: string;
  reviewer_id: string;
  rating: number;
  cleanliness_rating: number | null;
  condition_rating: number | null;
  value_rating: number | null;
  communication_rating: number | null;
  comment: string | null;
  approved: boolean;
  created_at: string;
  reviewer?: {
    first_name: string;
    last_name: string;
  };
}

export interface VehicleFilters {
  vehicleType?: VehicleType;
  brand?: string;
  priceMin?: number;
  priceMax?: number;
  transmission?: TransmissionType;
  fuelType?: FuelType;
  seats?: number;
  locationId?: string;
  locationName?: string; // Nom de la localisation pour recherche hiérarchique
  centerLat?: number;
  centerLng?: number;
  radiusKm?: number;
  startDate?: string;
  endDate?: string;
  startDateTime?: string; // Date et heure de début pour recherche par heure
  endDateTime?: string; // Date et heure de fin pour recherche par heure
  hourlyRentalOnly?: boolean; // Filtrer uniquement les véhicules avec location par heure
  rentalType?: RentalType; // Type de location recherché: 'daily' ou 'hourly'
  autoBooking?: boolean; // Mode de location: true = réservation automatique, false = sur demande
  withDriver?: boolean; // Filtrer les véhicules avec chauffeur: true = avec chauffeur, false = sans chauffeur
  /** Filtrer par type de réservation : intra ville uniquement, ou proposant hors ville (extra ville) */
  locationType?: 'intra_ville' | 'extra_ville';
  features?: string[];
  search?: string;
}
