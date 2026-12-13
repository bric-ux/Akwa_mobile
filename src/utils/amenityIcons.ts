import { amenitySlugFromValue } from '../catalog/amenityCatalog';

const SLUG_EMOJI: Record<string, string> = {
  wifi: '📶',
  ac: '❄️',
  heating: '🔥',
  fan: '🌀',
  kitchenette: '🍳',
  equipped_kitchen: '🍳',
  microwave: '📱',
  fridge: '🧊',
  freezer: '❄️',
  dishwasher: '🍽️',
  stove: '🍳',
  oven: '🔥',
  washer: '🧺',
  dryer: '🌪️',
  iron: '👔',
  free_parking: '🅿️',
  garage: '🏠',
  pool: '🏊‍♂️',
  jacuzzi: '🛁',
  sauna: '🧖‍♂️',
  garden: '🌳',
  balcony: '🌿',
  balcony_terrace: '🌿',
  terrace: '🏖️',
  flat_tv: '📺',
  tv: '📺',
  gym: '💪',
  beach_access: '🏖️',
  sea_view: '🌊',
  pets_allowed: '🐕',
  non_smoking: '🚭',
  sheets: '🛏️',
  towels: '🛁',
  elevator: '🛗',
  accessible: '♿',
  hot_water: '🚿',
};

// Mapping des équipements vers leurs icônes appropriées
export const getAmenityIcon = (amenityName: string): string => {
  const slug = amenitySlugFromValue(amenityName);
  if (slug && SLUG_EMOJI[slug]) return SLUG_EMOJI[slug];

  const iconMap: Record<string, string> = {
    // Connectivité
    'WiFi gratuit': '📶',
    
    // Confort
    'Climatisation': '❄️',
    'Chauffage': '🔥',
    'Ventilateur': '🌀',
    
    // Cuisine
    'Cuisine équipée': '🍳',
    'Micro-ondes': '📱',
    'Réfrigérateur': '🧊',
    'Congélateur': '❄️',
    'Lave-vaisselle': '🍽️',
    
    // Buanderie
    'Machine à laver': '🧺',
    'Sèche-linge': '🌪️',
    'Fer à repasser': '👔',
    
    // Parking
    'Parking gratuit': '🅿️',
    'Garage': '🏠',
    
    // Récréation
    'Piscine': '🏊‍♂️',
    'Jacuzzi': '🛁',
    'Sauna': '🧖‍♂️',
    'Terrasse': '🏖️',
    'Jardin': '🌳',
    'Balcon': '🌿',
    'Balcon/Terrasse': '🌿',
    
    // Divertissement
    'TV écran plat': '📺',
    'Câble/Satellite': '📡',
    'Netflix': '🎬',
    'Jeux vidéo': '🎮',
    'Livres': '📚',
    'Musique': '🎵',
    
    // Fitness
    'Salle de sport': '💪',
    'Équipement fitness': '🏋️‍♂️',
    'Yoga': '🧘‍♀️',
    
    // Localisation
    'Accès plage': '🏖️',
    'Vue sur mer': '🌊',
    'Centre-ville': '🏙️',
    'Transport public': '🚌',
    
    // Services
    'Service de ménage': '🧹',
    'Petit-déjeuner inclus': '🍳',
    'Concierge': '🎩',
    'Transfer aéroport': '✈️',
    'Réception 24h/24': '🕐',
    'Room service': '🍽️',
    
    // Politiques
    'Animaux acceptés': '🐕',
    'Non-fumeur': '🚭',
    'Fumeur autorisé': '🚬',
    
    // Sécurité
    'Coffre-fort': '🔒',
    'Système de sécurité': '🛡️',
    'Caméras de surveillance': '📹',
    'Interphone': '📞',
    
    // Divers
    'Linge de maison fourni': '🛏️',
    'Serviettes': '🛁',
    'Produits de toilette': '🧴',
    'Ascenseur': '🛗',
    'Escalier': '🪜',
    'Accès handicapés': '♿',
    'Chauffage central': '🔥',
    'Eau chaude': '🚿',
    'Espace de rangement': '📦',
    'Armoire': '📦',
    'Cuisinière': '🍳',
    'Four': '🔥',
  };

  return iconMap[amenityName] || '🏠'; // Icône par défaut
};

// Mapping des équipements vers les icônes Ionicons pour les filtres
export const getAmenityIonicIcon = (amenityName: string): string => {
  const iconMap: Record<string, string> = {
    // Connectivité
    'WiFi gratuit': 'wifi',
    
    // Confort
    'Climatisation': 'snow',
    'Chauffage': 'flame',
    'Ventilateur': 'leaf',
    'Eau chaude': 'water-outline',
    
    // Cuisine
    'Cuisine équipée': 'restaurant',
    'Micro-ondes': 'radio',
    'Réfrigérateur': 'snow',
    'Congélateur': 'snow',
    'Cuisinière': 'flame',
    'Four': 'flame',
    'Lave-vaisselle': 'water',
    
    // Buanderie
    'Machine à laver': 'shirt',
    'Sèche-linge': 'leaf',
    'Fer à repasser': 'shirt',
    
    // Parking
    'Parking gratuit': 'car',
    'Garage': 'car-sport',
    
    // Récréation
    'Piscine': 'water',
    'Jacuzzi': 'water-outline',
    'Sauna': 'flame-outline',
    'Terrasse': 'sunny',
    'Jardin': 'leaf',
    'Balcon': 'home',
    'Balcon/Terrasse': 'home',
    
    // Divertissement
    'TV écran plat': 'tv',
    'Télévision': 'tv',
    'Câble/Satellite': 'radio',
    'Netflix': 'play',
    'Jeux vidéo': 'game-controller',
    'Livres': 'library',
    'Musique': 'musical-notes',
    
    // Fitness
    'Salle de sport': 'barbell',
    'Équipement fitness': 'barbell',
    'Yoga': 'leaf',
    'Espace de rangement': 'archive-outline',
    'Armoire': 'archive-outline',
    
    // Localisation
    'Accès plage': 'umbrella-outline',
    'Vue sur mer': 'water',
    'Centre-ville': 'business',
    'Transport public': 'bus',
    
    // Services
    'Service de ménage': 'sparkles',
    'Petit-déjeuner inclus': 'cafe',
    'Concierge': 'people',
    'Transfer aéroport': 'airplane',
    'Réception 24h/24': 'time',
    'Room service': 'restaurant',
    
    // Politiques
    'Animaux acceptés': 'paw',
    'Non-fumeur': 'ban',
    'Fumeur autorisé': 'cigarette',
    
    // Sécurité
    'Coffre-fort': 'lock-closed',
    'Système de sécurité': 'shield',
    'Caméras de surveillance': 'videocam',
    'Interphone': 'call',
    
    // Divers
    'Linge de maison fourni': 'bed',
    'drap': 'bed-outline',
    'Draps fournis': 'bed-outline',
    'Serviettes': 'water',
    'Produits de toilette': 'medical',
    'Ascenseur': 'business-outline',
    'Escalier': 'stairs',
    'Accès handicapés': 'accessibility',
    'Chauffage central': 'flame',
  };

  if (iconMap[amenityName]) return iconMap[amenityName];

  // Recherche par mots-clés si pas de correspondance exacte
  const lowerName = amenityName.toLowerCase();
  // Équipements ajoutés à la main par les hôtes (même règles que le site, src/lib/amenityIcons.ts)
  if (lowerName.includes('drap') || lowerName.includes('literie') || lowerName.includes('linge de lit')) return 'bed-outline';
  if (lowerName.includes('aéroport') || lowerName.includes('aeroport') || lowerName.includes('airport')) return 'airplane-outline';
  if (lowerName.includes('ponton') || lowerName.includes('bateau') || lowerName.includes('pirogue')) return 'boat-outline';
  if (lowerName.includes('pêche') || lowerName.includes('peche')) return 'fish-outline';
  if (lowerName.includes('apatam') || lowerName.includes('paillote') || lowerName.includes('parasol') || lowerName.includes('transat')) return 'umbrella-outline';
  if (lowerName.includes('barbecue') || lowerName.includes('grill')) return 'flame-outline';
  if (lowerName.includes('électrogène') || lowerName.includes('electrogene') || lowerName.includes('onduleur') || lowerName.includes('solaire')) return 'flash-outline';
  if (lowerName.includes('gardien') || lowerName.includes('vigile')) return 'shield-checkmark-outline';
  if (lowerName.includes('travail') || lowerName.includes('bureau')) return 'laptop-outline';
  if (lowerName.includes('baignoire')) return 'water-outline';
  if (lowerName.includes('sèche linge') || lowerName.includes('sèche-linge')) return 'shirt-outline';
  if (lowerName.includes('fer à repasser') || lowerName.includes('fer a repasser')) return 'shirt-outline';
  if (lowerName.includes('sèche-cheveux') || lowerName.includes('seche-cheveux')) return 'cloud-outline';
  if (lowerName.includes('netflix') || lowerName.includes('canal')) return 'tv-outline';
  if (lowerName.includes('restaurant')) return 'restaurant-outline';
  if (lowerName.includes('véhicule') || lowerName.includes('vehicule') || lowerName.includes('navette')) return 'car-outline';
  if (lowerName.includes('aspirateur')) return 'sparkles-outline';
  if (lowerName.includes('wifi') || lowerName.includes('internet')) return 'wifi';
  if (lowerName.includes('parking') || lowerName.includes('voiture') || lowerName.includes('garage')) return 'car';
  if (lowerName.includes('piscine')) return 'water';
  if (lowerName.includes('jacuzzi')) return 'water-outline';
  if (lowerName.includes('sauna')) return 'flame-outline';
  if (lowerName.includes('ascenseur') || lowerName.includes('elevator')) return 'business-outline';
  if (lowerName.includes('eau chaude') || lowerName.includes('douche')) return 'water-outline';
  if (lowerName.includes('armoire') || lowerName.includes('rangement') || lowerName.includes('placard')) return 'archive-outline';
  if (lowerName.includes('cuisinière')) return 'flame';
  if (lowerName.includes('four')) return 'flame';
  if (lowerName.includes('congélateur') || lowerName.includes('freezer')) return 'snow';
  if (lowerName.includes('climatisation') || lowerName.includes('air')) return 'snow';
  if (lowerName.includes('cuisine')) return 'restaurant';
  if (lowerName.includes('machine à laver') || lowerName.includes('lave-linge')) return 'shirt';
  if (lowerName.includes('télévision') || lowerName.includes('tv')) return 'tv';
  
  return 'checkmark-circle-outline'; // Icône par défaut (la maison laissait croire à un logement)
};

// Fonction pour obtenir l'icône d'un équipement avec fallback
export const getAmenityIconWithFallback = (amenityName: string, fallbackIcon?: string): string => {
  return getAmenityIcon(amenityName) || fallbackIcon || '🏠';
};


