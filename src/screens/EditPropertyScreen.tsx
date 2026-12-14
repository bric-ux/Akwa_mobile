import { useAuth } from '../services/AuthContext';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Switch,
  Image,
  Modal,
  Dimensions,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import AppVideo from '../components/AppVideo';
import { useProperties } from '../hooks/useProperties';
import { Property, CategorizedPhoto } from '../types';
import { supabase } from '../services/supabase';
import { useAmenities } from '../hooks/useAmenities';
import { useHostApplications } from '../hooks/useHostApplications';
import CitySearchInputModal from '../components/CitySearchInputModal';
import PropertyLocationPicker, {
  type PropertyLocationPickerValue,
} from '../components/PropertyLocationPicker';
import { isLocationUuid } from '../lib/geolocation';
import MediaThumb from '../components/MediaThumb';
import { uploadPropertyMediaToStorage } from '../lib/uploadPropertyMedia';
import {
  friendlyHostApplicationDbError,
  mapHostApplicationDiscounts,
} from '../utils/hostApplicationNumbers';
import { isVideoUrl, normalizePropertyPhotoRows } from '../utils/media';
import { normalizeVirtualTourUrl } from '../utils/virtualTourUrl';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const MAX_EDIT_PROPERTY_VIDEOS = 5;

type EditPropertyRouteParams = {
  propertyId: string;
};

const EditPropertyScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<{ EditProperty: EditPropertyRouteParams }, 'EditProperty'>>();
  const { propertyId } = route.params;
  const { getPropertyById } = useProperties();
  const { getAmenities } = useHostApplications();
  const insets = useSafeAreaInsets();
  
  const [property, setProperty] = useState<Property | null>(null);
  const { user: authUser } = useAuth();
  // Co-hôte « Gestion complète » : mêmes écrans, sans les réglages de paiement.
  const isCohostEditor = !!authUser && !!(property as any)?.host_id && (property as any).host_id !== authUser.id;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [availableAmenities, setAvailableAmenities] = useState<any[]>([]);
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [customAmenities, setCustomAmenities] = useState<string>('');
  const [selectedLocation, setSelectedLocation] = useState<any>(null);
  const [locationDisplay, setLocationDisplay] = useState<string>('');
  const [preciseLocation, setPreciseLocation] = useState<PropertyLocationPickerValue>({
    coords: null,
    locationLabel: '',
    matchedLocation: null,
  });
  
  // États du formulaire
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    price_per_night: '',
    max_guests: '',
    bedrooms: '',
    bathrooms: '',
    property_type: 'apartment',
    cleaning_fee: '',
    taxes: '',
    free_cleaning_min_days: '',
    minimum_nights: '',
    auto_booking: false,
    allow_partial_payment: false,
    discount_enabled: false,
    discount_min_nights: '',
    discount_percentage: '',
    is_monthly_rental: false,
    monthly_rent_price: '',
    security_deposit: '',
    minimum_duration_months: '',
    charges_included: false,
    cancellation_policy: 'flexible' as 'flexible' | 'moderate' | 'strict' | 'non_refundable',
    virtual_tour_url: '',
  });

  const propertyTypes = [
    { value: 'apartment', label: 'Appartement' },
    { value: 'house', label: 'Maison' },
    { value: 'villa', label: 'Villa' },
    { value: 'eco_lodge', label: 'Éco-lodge' },
    { value: 'other', label: 'Autre' },
  ];

  const CANCELLATION_POLICIES = [
    { value: 'flexible' as const, label: 'Flexible', description: 'Remboursement intégral jusqu\'à 24h avant l\'arrivée' },
    { value: 'moderate' as const, label: 'Modérée', description: 'Remboursement intégral jusqu\'à 5 jours avant l\'arrivée' },
    { value: 'strict' as const, label: 'Stricte', description: 'Remboursement 50% jusqu\'à 7 jours avant ; moins de 7 jours : taxes au prorata uniquement' },
    { value: 'non_refundable' as const, label: 'Non remboursable', description: 'Aucun remboursement en cas d\'annulation par le voyageur' },
  ];

  // États pour la gestion des photos
  const [photos, setPhotos] = useState<CategorizedPhoto[]>([]);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [showImageGallery, setShowImageGallery] = useState(false);
  const [galleryStartIndex, setGalleryStartIndex] = useState(0);
  const galleryScrollViewRef = useRef<ScrollView>(null);

  // Scroller vers l'image sélectionnée quand la galerie s'ouvre
  useEffect(() => {
    if (showImageGallery && galleryScrollViewRef.current) {
      setTimeout(() => {
        galleryScrollViewRef.current?.scrollTo({
          x: galleryStartIndex * SCREEN_WIDTH,
          animated: false,
        });
      }, 100);
    }
  }, [showImageGallery, galleryStartIndex]);

  useEffect(() => {
    loadProperty();
    loadAmenities();
  }, [propertyId]);

  const loadAmenities = async () => {
    const amenities = await getAmenities();
    setAvailableAmenities(amenities);
  };

  const loadProperty = async () => {
    try {
      setLoading(true);
      const propertyData = await getPropertyById(propertyId);
      
      if (propertyData) {
        setProperty(propertyData);
        setFormData({
          title: propertyData.title || '',
          description: propertyData.description || '',
          price_per_night: propertyData.price_per_night?.toString() || '',
          max_guests: propertyData.max_guests?.toString() || '',
          bedrooms: propertyData.bedrooms?.toString() || '',
          bathrooms: propertyData.bathrooms?.toString() || '',
          property_type: propertyData.property_type || 'apartment',
          cleaning_fee: propertyData.cleaning_fee?.toString() || '',
          taxes: propertyData.taxes?.toString() || '0',
          free_cleaning_min_days: propertyData.free_cleaning_min_days?.toString() || '',
          minimum_nights: propertyData.minimum_nights?.toString() || '',
          auto_booking: propertyData.auto_booking || false,
          allow_partial_payment: propertyData.allow_partial_payment || false,
          discount_enabled: propertyData.discount_enabled || false,
          discount_min_nights: propertyData.discount_min_nights?.toString() || '',
          discount_percentage: propertyData.discount_percentage?.toString() || '',
          is_monthly_rental: propertyData.is_monthly_rental || false,
          monthly_rent_price: propertyData.monthly_rent_price?.toString() || '',
          security_deposit: propertyData.security_deposit?.toString() || '',
          minimum_duration_months: propertyData.minimum_duration_months?.toString() || '',
          charges_included: propertyData.charges_included || false,
          cancellation_policy: (propertyData as any).cancellation_policy || 'flexible',
          virtual_tour_url: (propertyData as any).virtual_tour_url || '',
        });

        // Charger les photos
        if (propertyData.photos && propertyData.photos.length > 0) {
          const loadedPhotos = propertyData.photos.map((photo: any) => ({
            ...photo,
            is_main: photo.is_main || photo.isMain || false,
          }));
          setPhotos(normalizePropertyPhotoRows(loadedPhotos));
        }

        // Charger les équipements sélectionnés
        // propertyData.amenities contient des objets {id, name, icon}
        // On doit extraire les noms pour selectedAmenities qui est un tableau de strings
        // Exclure les équipements personnalisés (icône '➕') car ils sont gérés séparément
        if (propertyData.amenities && Array.isArray(propertyData.amenities)) {
          const amenityNames = propertyData.amenities
            .map((amenity: any) => {
              // Si c'est un objet avec name, utiliser name
              if (typeof amenity === 'object' && amenity.name) {
                // Exclure les équipements personnalisés (icône '➕')
                if (amenity.icon === '➕') {
                  return null;
                }
                return amenity.name;
              }
              // Si c'est déjà une string, l'utiliser directement
              if (typeof amenity === 'string') {
                return amenity;
              }
              return null;
            })
            .filter((name: string | null) => name !== null && name !== '');
          
          console.log('📋 Équipements standards chargés:', amenityNames);
          setSelectedAmenities(amenityNames);
        }
        
        // Charger les équipements personnalisés
        if (propertyData.custom_amenities && Array.isArray(propertyData.custom_amenities)) {
          setCustomAmenities(propertyData.custom_amenities.join(', '));
        } else if (propertyData.custom_amenities) {
          setCustomAmenities(propertyData.custom_amenities);
        }
        
        // Charger la localisation + pin GPS
        const locObj =
          propertyData.location && typeof propertyData.location === 'object'
            ? propertyData.location
            : (propertyData as any).locations && typeof (propertyData as any).locations === 'object'
              ? (propertyData as any).locations
              : null;
        const locName =
          locObj?.name ||
          (typeof propertyData.location === 'string' ? propertyData.location : '') ||
          '';
        const locId = propertyData.location_id || locObj?.id || null;

        console.log('📍 [loc] LOAD raw', {
          propertyId,
          db_latitude: propertyData.latitude,
          db_longitude: propertyData.longitude,
          location_id: locId,
          locObj: locObj
            ? { id: locObj.id, name: locObj.name, type: locObj.type, lat: locObj.latitude, lng: locObj.longitude }
            : null,
        });

        // Libellé précis hors catalogue (ex. quartier OSM absent de locations)
        const savedLabel =
          (typeof propertyData.location_label === 'string' &&
          propertyData.location_label.trim()
            ? propertyData.location_label.trim()
            : '') || locName;

        if (locObj || locName || savedLabel) {
          if (locObj) setSelectedLocation(locObj);
          setLocationDisplay(savedLabel);
        }

        const propLat = Number(
          propertyData.latitude ?? locObj?.latitude
        );
        const propLng = Number(
          propertyData.longitude ?? locObj?.longitude
        );
        console.log('📍 [loc] LOAD pin utilisé', {
          propLat,
          propLng,
          source:
            propertyData.latitude != null && propertyData.longitude != null
              ? 'properties.lat/lng'
              : 'locations.lat/lng (fallback)',
          displayName: savedLabel,
          location_label: propertyData.location_label ?? null,
          locName,
        });
        if (Number.isFinite(propLat) && Number.isFinite(propLng)) {
          const matched = locId
            ? {
                id: String(locId),
                name: locName || 'Localisation',
                type: (locObj?.type || 'neighborhood') as any,
                parent_id: locObj?.parent_id ?? null,
                latitude: propLat,
                longitude: propLng,
                region: locObj?.region,
                commune: locObj?.commune,
                city_id: locObj?.city_id,
              }
            : null;
          setPreciseLocation({
            coords: { latitude: propLat, longitude: propLng },
            locationLabel: savedLabel,
            matchedLocation: matched,
          });
          if (locId && !locObj) {
            setSelectedLocation({
              id: locId,
              name: locName,
              latitude: propLat,
              longitude: propLng,
            });
          }
        }
      }
    } catch (error) {
      console.error('Erreur lors du chargement de la propriété:', error);
      Alert.alert('Erreur', 'Impossible de charger les détails de la propriété');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);

      // Validation des champs obligatoires
      if (!formData.title.trim()) {
        Alert.alert('Erreur', 'Le titre est obligatoire');
        return;
      }

      if (!formData.price_per_night || isNaN(Number(formData.price_per_night))) {
        Alert.alert('Erreur', 'Le prix par nuit doit être un nombre valide');
        return;
      }

      const normalizedTour = normalizeVirtualTourUrl(formData.virtual_tour_url);
      if (formData.virtual_tour_url.trim() && !normalizedTour) {
        Alert.alert(
          'URL invalide',
          'La visite virtuelle doit être une adresse HTTPS complète (ex. lien Matterport ou Kuula).'
        );
        return;
      }

      // Préparer les données pour la mise à jour
      const discounts = mapHostApplicationDiscounts({
        discountEnabled: formData.discount_enabled,
        discountMinNights: formData.discount_min_nights
          ? Number(formData.discount_min_nights)
          : null,
        discountPercentage: formData.discount_percentage
          ? Number(formData.discount_percentage)
          : null,
      });

      const updateData: any = {
        title: formData.title.trim(),
        description: formData.description.trim(),
        price_per_night: Number(formData.price_per_night),
        max_guests: formData.max_guests ? Number(formData.max_guests) : null,
        bedrooms: formData.bedrooms ? Number(formData.bedrooms) : null,
        bathrooms: formData.bathrooms ? Number(formData.bathrooms) : null,
        property_type: formData.property_type,
        cleaning_fee: formData.cleaning_fee ? Number(formData.cleaning_fee) : null,
        taxes: 0,
        free_cleaning_min_days: formData.free_cleaning_min_days ? Number(formData.free_cleaning_min_days) : null,
        minimum_nights: formData.minimum_nights ? Number(formData.minimum_nights) : null,
        amenities: selectedAmenities,
        custom_amenities: customAmenities.trim() 
          ? customAmenities.split(',').map(a => a.trim()).filter(a => a.length > 0)
          : null,
        auto_booking: formData.auto_booking,
        // Paiement partiel : réglage de paiement, réservé à l'hôte principal.
        ...(isCohostEditor ? {} : { allow_partial_payment: formData.allow_partial_payment }),
        ...discounts,
        cancellation_policy: formData.cancellation_policy || 'flexible',
        virtual_tour_url: normalizedTour,
        updated_at: new Date().toISOString(),
      };
      
      // Localisation : préférer le match carte/GPS (quartier) puis la recherche texte
      // Ne jamais envoyer un id OSM (`osm_…`) comme location_id UUID
      const locCandidate =
        (isLocationUuid(preciseLocation.matchedLocation?.id)
          ? preciseLocation.matchedLocation!.id
          : null) ??
        (isLocationUuid(selectedLocation?.id) ? selectedLocation.id : null);
      if (locCandidate) {
        updateData.location_id = locCandidate;
      }

      if (
        preciseLocation.coords &&
        Number.isFinite(preciseLocation.coords.latitude) &&
        Number.isFinite(preciseLocation.coords.longitude)
      ) {
        updateData.latitude = preciseLocation.coords.latitude;
        updateData.longitude = preciseLocation.coords.longitude;
      } else {
        throw new Error(
          'Placez le pin sur la carte ou utilisez le GPS pour enregistrer la position précise.',
        );
      }

      // Pas tous les quartiers sont en DB → on garde la ville en location_id
      // et on persiste le libellé précis (OSM) dans location_label (nullable, safe pour anciennes apps).
      const preciseLabel =
        preciseLocation.locationLabel?.trim() ||
        locationDisplay.trim() ||
        preciseLocation.addressDetailsSuggestion?.trim() ||
        '';
      if (preciseLabel) {
        updateData.location_label = preciseLabel;
      }

      console.log('📍 [loc] SAVE payload', {
        propertyId,
        location_id: updateData.location_id ?? '(non envoyé)',
        latitude: updateData.latitude,
        longitude: updateData.longitude,
        location_label: updateData.location_label ?? null,
        matched: preciseLocation.matchedLocation
          ? {
              id: preciseLocation.matchedLocation.id,
              name: preciseLocation.matchedLocation.name,
              type: preciseLocation.matchedLocation.type,
            }
          : null,
        selectedLocation: selectedLocation
          ? { id: selectedLocation.id, name: selectedLocation.name, type: selectedLocation.type }
          : null,
        locationDisplay,
        preciseLabel: preciseLocation.locationLabel,
      });

      // Mettre à jour la propriété
      const { data: savedRow, error } = await supabase
        .from('properties')
        .update(updateData)
        .eq('id', propertyId)
        .select('id, location_id, latitude, longitude, location_label')
        .maybeSingle();

      if (error) {
        console.error('📍 [loc] SAVE erreur supabase', error);
        throw error;
      }

      console.log('📍 [loc] SAVE confirmé en DB', savedRow);

      // Supprimer les anciennes photos
      await supabase
        .from('property_photos')
        .delete()
        .eq('property_id', propertyId);

      // Ajouter les nouvelles photos (upload des fichiers locaux avant insert)
      if (photos.length > 0) {
        const resolvedForInsert: Array<{
          property_id: string;
          url: string;
          category: string;
          display_order: number;
          is_main: boolean;
        }> = [];

        for (let index = 0; index < photos.length; index++) {
          const photo = photos[index];
          let url = photo.url;
          if (url.startsWith('file://') || url.startsWith('content://')) {
            url = await uploadPropertyMediaToStorage(url);
          }
          const vid = isVideoUrl(url);
          resolvedForInsert.push({
            property_id: propertyId,
            url,
            category: vid ? 'autre' : photo.category,
            display_order: index,
            is_main: vid ? false : Boolean(photo.is_main || photo.isMain),
          });
        }

        const photosToInsert = normalizePropertyPhotoRows(resolvedForInsert).map((row, index) => ({
          property_id: propertyId,
          url: row.url,
          category: row.category,
          display_order: index,
          is_main: row.is_main,
        }));

        const { error: photosError } = await supabase
          .from('property_photos')
          .insert(photosToInsert);

        if (photosError) {
          console.error('Erreur lors de la sauvegarde des photos:', photosError);
        }

        const imageUrls = photosToInsert.map((p) => p.url);
        await supabase
          .from('properties')
          .update({ images: imageUrls })
          .eq('id', propertyId);
      }

      Alert.alert(
        'Succès',
        'Propriété mise à jour avec succès',
        [
          {
            text: 'OK',
            onPress: () => navigation.goBack(),
          },
        ]
      );

    } catch (error: any) {
      console.error('Erreur lors de la sauvegarde:', error);
      Alert.alert(
        'Erreur',
        friendlyHostApplicationDbError(error?.message || 'Impossible de sauvegarder les modifications'),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleInputChange = (field: string, value: string | boolean) => {
    setFormData(prev => ({
      ...prev,
      [field]: value,
    }));
  };

  // Fonctions pour gérer les photos
  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission requise', 'Nous avons besoin de l\'accès à vos photos.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsMultipleSelection: true,
      quality: 0.8,
    });

    if (!result.canceled && result.assets) {
      const newPhotos = result.assets.map((asset, index) => ({
        id: `temp-${Date.now()}-${index}`,
        property_id: propertyId,
        url: asset.uri,
        category: 'autre' as const,
        display_order: photos.length + index,
        created_at: new Date().toISOString(),
        is_main: photos.length === 0 && index === 0,
      }));

      setPhotos((prev) => normalizePropertyPhotoRows([...prev, ...newPhotos]));
    }
  };

  const pickVideo = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission requise', 'Accès à la médiathèque nécessaire pour les vidéos.');
      return;
    }

    const videoCount = photos.filter((p) => isVideoUrl(p.url)).length;
    if (videoCount >= MAX_EDIT_PROPERTY_VIDEOS) {
      Alert.alert('Limite', `Maximum ${MAX_EDIT_PROPERTY_VIDEOS} vidéos.`);
      return;
    }
    if (photos.length >= 30) {
      Alert.alert('Limite', 'Maximum 30 médias.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'videos',
      allowsMultipleSelection: true,
      selectionLimit: Math.min(30 - photos.length, MAX_EDIT_PROPERTY_VIDEOS - videoCount),
      quality: 1,
    });

    if (!result.canceled && result.assets?.length) {
      const newPhotos = result.assets.map((asset, index) => ({
        id: `temp-v-${Date.now()}-${index}`,
        property_id: propertyId,
        url: asset.uri,
        category: 'autre' as const,
        display_order: photos.length + index,
        created_at: new Date().toISOString(),
        is_main: false,
      }));
      setPhotos((prev) => normalizePropertyPhotoRows([...prev, ...newPhotos]));
    }
  };

  const removeImage = (index: number) => {
    Alert.alert(
      'Supprimer la photo',
      'Êtes-vous sûr de vouloir supprimer cette photo ?',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: () => {
            const removed = photos[index];
            const newPhotos = photos.filter((_, i) => i !== index);
            
            // Si la photo supprimée était principale et qu'il reste des photos, définir la première comme principale
            if ((removed?.is_main || removed?.isMain) && newPhotos.length > 0) {
              newPhotos[0].is_main = true;
            }

            setPhotos(normalizePropertyPhotoRows(newPhotos));
          },
        },
      ]
    );
  };

  const setMainPhoto = (index: number) => {
    const p = photos[index];
    if (p && isVideoUrl(p.url)) {
      Alert.alert('Photo principale', 'La vignette doit être une image, pas une vidéo.');
      return;
    }
    setPhotos((prev) =>
      normalizePropertyPhotoRows(
        prev.map((photo, i) => ({
          ...photo,
          is_main: i === index,
          isMain: i === index,
        }))
      )
    );
  };

  const openCategoryModal = (index: number) => {
    setCurrentPhotoIndex(index);
    setShowCategoryModal(true);
  };

  const selectCategory = (category: string) => {
    const newPhotos = [...photos];
    if (newPhotos[currentPhotoIndex]) {
      newPhotos[currentPhotoIndex] = {
        ...newPhotos[currentPhotoIndex],
        category: category as CategorizedPhoto['category'],
      };
      setPhotos(newPhotos);
    }
    setShowCategoryModal(false);
  };

  const toggleAmenity = (amenityName: string) => {
    setSelectedAmenities(prev => 
      prev.includes(amenityName) 
        ? prev.filter(name => name !== amenityName)
        : [...prev, amenityName]
    );
  };

  const getCategoryLabel = (category: string, url?: string) => {
    if (url && isVideoUrl(url)) return '🎬 Vidéo';
    const labels: Record<string, string> = {
      chambre: '🛏️ Chambre',
      salle_de_bain: '🚿 Salle de bain',
      cuisine: '🍳 Cuisine',
      jardin: '🌳 Jardin',
      salon: '🛋️ Salon',
      exterieur: '🏡 Extérieur',
      terrasse: '☀️ Terrasse',
      balcon: '🪴 Balcon',
      autre: '📷 Autre',
    };
    return labels[category] || '📷 Autre';
  };

  const handleImagePress = (index: number) => {
    setGalleryStartIndex(index);
    setShowImageGallery(true);
  };

  const handlePrevImage = () => {
    const newIndex = galleryStartIndex > 0 ? galleryStartIndex - 1 : photos.length - 1;
    setGalleryStartIndex(newIndex);
    galleryScrollViewRef.current?.scrollTo({
      x: newIndex * SCREEN_WIDTH,
      animated: true,
    });
  };

  const handleNextImage = () => {
    const newIndex = galleryStartIndex < photos.length - 1 ? galleryStartIndex + 1 : 0;
    setGalleryStartIndex(newIndex);
    galleryScrollViewRef.current?.scrollTo({
      x: newIndex * SCREEN_WIDTH,
      animated: true,
    });
  };

  const renderPhotosSection = () => (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Photos et vidéos</Text>
      
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.photoScroll}>
        {photos.map((photo, index) => (
          <View key={photo.id || index} style={styles.photoContainer}>
            <TouchableOpacity
              onPress={() => handleImagePress(index)}
              activeOpacity={0.9}
              style={styles.photoTouchable}
            >
              <MediaThumb uri={photo.url} style={styles.photo} isVideo={isVideoUrl(photo.url)} />
              {/* Indicateur que l'image est cliquable */}
              <View style={styles.imageClickIndicator}>
                <Ionicons name="expand-outline" size={20} color="#fff" />
              </View>
            </TouchableOpacity>
            
            <TouchableOpacity
              style={styles.removePhotoButton}
              onPress={(e) => {
                e.stopPropagation();
                removeImage(index);
              }}
            >
              <Ionicons name="close-circle" size={24} color="#ff4444" />
            </TouchableOpacity>
            
            {/* Badge photo principale */}
            {photo.is_main && !isVideoUrl(photo.url) && (
              <View style={styles.mainPhotoBadge}>
                <Ionicons name="star" size={14} color="#FFD700" />
                <Text style={styles.mainPhotoBadgeText}>Principale</Text>
              </View>
            )}
            
            {/* Boutons d'action en bas */}
            <View style={styles.photoActionsContainer}>
              {/* Bouton pour définir comme principale */}
              {!photo.is_main && !isVideoUrl(photo.url) && (
                <TouchableOpacity
                  style={styles.setMainPhotoButton}
                  onPress={(e) => {
                    e.stopPropagation();
                    setMainPhoto(index);
                  }}
                >
                  <Ionicons name="star-outline" size={14} color="#fff" />
                </TouchableOpacity>
              )}
              
              {/* Bouton catégorie */}
              {!isVideoUrl(photo.url) && (
                <TouchableOpacity
                  style={styles.categoryButton}
                  onPress={(e) => {
                    e.stopPropagation();
                    openCategoryModal(index);
                  }}
                >
                  <Text style={styles.categoryText} numberOfLines={1}>
                    {getCategoryLabel(photo.category, photo.url)}
                  </Text>
                </TouchableOpacity>
              )}
              {isVideoUrl(photo.url) && (
                <View style={[styles.categoryButton, styles.categoryButtonVideo]}>
                  <Text style={styles.categoryText} numberOfLines={1}>
                    {getCategoryLabel(photo.category, photo.url)}
                  </Text>
                </View>
              )}
            </View>
          </View>
        ))}
        
        {photos.length < 30 && (
          <>
            <TouchableOpacity style={styles.addPhotoButton} onPress={pickImage}>
              <Ionicons name="add" size={40} color="#999" />
              <Text style={styles.addPhotoButtonText}>Photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.addPhotoButton, styles.addVideoButtonEdit]} onPress={pickVideo}>
              <Ionicons name="videocam-outline" size={32} color="#64748b" />
              <Text style={styles.addPhotoButtonText}>Vidéo</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {/* Modal de sélection de catégorie */}
      <Modal
        visible={showCategoryModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCategoryModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Choisir une catégorie</Text>
              <TouchableOpacity onPress={() => setShowCategoryModal(false)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            
            <ScrollView>
              {[
                { value: 'chambre', label: '🛏️ Chambre' },
                { value: 'salle_de_bain', label: '🚿 Salle de bain' },
                { value: 'cuisine', label: '🍳 Cuisine' },
                { value: 'jardin', label: '🌳 Jardin' },
                { value: 'salon', label: '🛋️ Salon' },
                { value: 'exterieur', label: '🏡 Extérieur' },
                { value: 'terrasse', label: '☀️ Terrasse' },
                { value: 'balcon', label: '🪴 Balcon' },
                { value: 'autre', label: '📷 Autre' },
              ].map((category) => (
                <TouchableOpacity
                  key={category.value}
                  style={styles.categoryOption}
                  onPress={() => selectCategory(category.value)}
                >
                  <Text style={styles.categoryOptionText}>{category.label}</Text>
                  {photos[currentPhotoIndex]?.category === category.value && (
                    <Ionicons name="checkmark" size={24} color="#2E7D32" />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );

  // Modal Galerie d'images
  const renderImageGalleryModal = () => (
      <Modal
        visible={showImageGallery}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowImageGallery(false)}
        statusBarTranslucent={true}
      >
        <StatusBar backgroundColor="rgba(0, 0, 0, 0.95)" barStyle="light-content" />
        <View style={styles.galleryModalContainer}>
          <View style={[styles.galleryHeader, { paddingTop: insets.top + 12 }]}>
            <Text style={styles.galleryTitle} numberOfLines={1}>
              {property?.title || 'Galerie d\'images'}
            </Text>
            <TouchableOpacity
              style={styles.galleryCloseButton}
              onPress={() => setShowImageGallery(false)}
            >
              <Ionicons name="close" size={24} color="#fff" />
            </TouchableOpacity>
          </View>

        <View style={styles.galleryImageContainer}>
          <ScrollView
            ref={galleryScrollViewRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(event) => {
              const index = Math.round(event.nativeEvent.contentOffset.x / SCREEN_WIDTH);
              setGalleryStartIndex(index);
            }}
            style={styles.galleryScrollView}
            contentContainerStyle={styles.galleryScrollContent}
          >
            {photos.map((photo, index) => (
              <View key={photo.id || index} style={styles.galleryImageWrapper}>
                {isVideoUrl(photo.url) ? (
                  <AppVideo
                    source={{ uri: photo.url }}
                    style={styles.galleryImage}
                    contentFit="contain"
                    nativeControls
                    shouldPlay={false}
                  />
                ) : (
                  <Image
                    source={{ uri: photo.url }}
                    style={styles.galleryImage}
                    resizeMode="contain"
                  />
                )}
              </View>
            ))}
          </ScrollView>

          {photos.length > 1 && (
            <>
              <TouchableOpacity
                style={[styles.galleryNavButton, styles.galleryNavButtonLeft]}
                onPress={handlePrevImage}
              >
                <Ionicons name="chevron-back" size={32} color="#fff" />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.galleryNavButton, styles.galleryNavButtonRight]}
                onPress={handleNextImage}
              >
                <Ionicons name="chevron-forward" size={32} color="#fff" />
              </TouchableOpacity>
            </>
          )}
        </View>

        {photos.length > 1 && (
          <View style={styles.galleryFooter}>
            <View style={styles.galleryCounter}>
              <Text style={styles.galleryCounterText}>
                {galleryStartIndex + 1} / {photos.length}
              </Text>
            </View>
          </View>
        )}
        </View>
      </Modal>
  );

  const renderInputField = (
    label: string,
    field: string,
    value: string,
    placeholder: string,
    keyboardType: 'default' | 'numeric' = 'default',
    multiline: boolean = false
  ) => (
    <View style={styles.inputGroup}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && styles.textArea]}
        value={value}
        onChangeText={(text) => handleInputChange(field, text)}
        placeholder={placeholder}
        keyboardType={keyboardType}
        multiline={multiline}
        numberOfLines={multiline ? 4 : 1}
      />
    </View>
  );

  const renderSwitchField = (
    label: string,
    field: string,
    value: boolean,
    description?: string
  ) => (
    <View style={styles.switchGroup}>
      <View style={styles.switchHeader}>
        <Text style={styles.switchLabel}>{label}</Text>
        <Switch
          value={value}
          onValueChange={(newValue) => handleInputChange(field, newValue)}
          trackColor={{ false: '#e0e0e0', true: '#2E7D32' }}
          thumbColor={value ? '#fff' : '#f4f3f4'}
        />
      </View>
      {description && (
        <Text style={styles.switchDescription}>{description}</Text>
      )}
    </View>
  );

  const renderSelectField = (
    label: string,
    field: string,
    value: string,
    options: { value: string; label: string }[]
  ) => (
    <View style={styles.inputGroup}>
      <Text style={styles.inputLabel}>{label}</Text>
      <View style={styles.selectContainer}>
        {options.map((option) => (
          <TouchableOpacity
            key={option.value}
            style={[
              styles.selectOption,
              value === option.value && styles.selectOptionActive,
            ]}
            onPress={() => handleInputChange(field, option.value)}
          >
            <Text
              style={[
                styles.selectOptionText,
                value === option.value && styles.selectOptionTextActive,
              ]}
            >
              {option.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#2E7D32" />
          <Text style={styles.loadingText}>Chargement de la propriété...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!property) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.centerContainer}>
          <Ionicons name="home-outline" size={64} color="#ccc" />
          <Text style={styles.emptyTitle}>Propriété non trouvée</Text>
          <Text style={styles.emptySubtitle}>
            Cette propriété n'existe pas ou vous n'avez pas les permissions pour la modifier.
          </Text>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.backButtonText}>Retour</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.headerButton}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Modifier les informations du logement</Text>
        <TouchableOpacity
          onPress={handleSave}
          style={styles.saveButton}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#2E7D32" />
          ) : (
            <Text style={styles.saveButtonText}>Sauvegarder</Text>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView 
        style={styles.content} 
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Informations de base */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Informations de base</Text>
          
          {renderInputField(
            'Titre *',
            'title',
            formData.title,
            'Titre de votre propriété'
          )}
          
          {renderInputField(
            'Description',
            'description',
            formData.description,
            'Décrivez votre propriété',
            'default',
            true
          )}

          {renderInputField(
            'Visite virtuelle (optionnel)',
            'virtual_tour_url',
            formData.virtual_tour_url,
            'https://… (Matterport, Kuula, etc.)'
          )}
          <Text style={styles.helpText}>
            Collez le lien public en HTTPS. Les voyageurs pourront ouvrir la visite depuis la fiche annonce.
          </Text>
          
          {renderSelectField(
            'Type de propriété',
            'property_type',
            formData.property_type,
            propertyTypes
          )}
          
          {/* Localisation */}
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Localisation *</Text>
            <CitySearchInputModal
              value={locationDisplay}
              onChange={(result) => {
                if (result) {
                  setSelectedLocation(result);
                  setLocationDisplay(result.name);
                  const lat = result.latitude != null ? Number(result.latitude) : NaN;
                  const lng = result.longitude != null ? Number(result.longitude) : NaN;
                  if (Number.isFinite(lat) && Number.isFinite(lng)) {
                    setPreciseLocation({
                      coords: { latitude: lat, longitude: lng },
                      locationLabel: result.name,
                      matchedLocation: isLocationUuid(result.id)
                        ? {
                            id: result.id,
                            name: result.name,
                            type: result.type,
                            parent_id: result.parent_id,
                            latitude: lat,
                            longitude: lng,
                            region: result.region,
                            commune: result.commune,
                            city_id: result.city_id,
                          }
                        : null,
                    });
                  }
                } else {
                  setSelectedLocation(null);
                  setLocationDisplay('');
                  setPreciseLocation({
                    coords: null,
                    locationLabel: '',
                    matchedLocation: null,
                  });
                }
              }}
              placeholder="Rechercher ville, commune ou quartier..."
            />
            <Text style={styles.helpText}>
              Recherchez votre ville, commune ou quartier, puis affinez avec le GPS ou le pin.
            </Text>
            <View style={{ marginTop: 12 }}>
              <PropertyLocationPicker
                value={preciseLocation}
                onChange={(next) => {
                  setPreciseLocation(next);
                  if (next.matchedLocation) {
                    setSelectedLocation({
                      id: next.matchedLocation.id,
                      name: next.matchedLocation.name,
                      type: next.matchedLocation.type,
                      parent_id: next.matchedLocation.parent_id,
                      latitude: next.matchedLocation.latitude,
                      longitude: next.matchedLocation.longitude,
                      region: next.matchedLocation.region,
                      commune: next.matchedLocation.commune,
                      city_id: next.matchedLocation.city_id,
                    });
                  }
                  if (next.locationLabel?.trim()) {
                    setLocationDisplay(next.locationLabel.trim());
                  }
                }}
                onLocationLabelChange={(label) => {
                  if (label?.trim()) setLocationDisplay(label.trim());
                }}
                height={240}
              />
            </View>
          </View>
        </View>

        {/* Photos */}
        {renderPhotosSection()}

        {/* Capacité */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Capacité</Text>
          
          {renderInputField(
            'Capacité maximale',
            'max_guests',
            formData.max_guests,
            'Nombre de voyageurs',
            'numeric'
          )}
          
          {renderInputField(
            'Nombre de chambres',
            'bedrooms',
            formData.bedrooms,
            'Nombre de chambres',
            'numeric'
          )}
          
          {renderInputField(
            'Nombre de salles de bain',
            'bathrooms',
            formData.bathrooms,
            'Nombre de salles de bain',
            'numeric'
          )}
        </View>

        {/* Équipements */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Équipements</Text>
          <Text style={styles.sectionSubtitle}>
            Sélectionnez les équipements disponibles dans votre logement
          </Text>
          
          <View style={styles.amenitiesGrid}>
            {availableAmenities.map((amenity) => (
              <TouchableOpacity
                key={amenity.id}
                style={[
                  styles.amenityItem,
                  selectedAmenities.includes(amenity.name) && styles.amenityItemSelected
                ]}
                onPress={() => toggleAmenity(amenity.name)}
              >
                <Text style={[
                  styles.amenityText,
                  selectedAmenities.includes(amenity.name) && styles.amenityTextSelected
                ]}>
                  {amenity.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          
          {/* Champ pour les équipements personnalisés */}
          <View style={styles.customAmenitiesSection}>
            <Text style={styles.inputLabel}>Autres équipements (non listés ci-dessus)</Text>
            <Text style={styles.hint}>
              Ajoutez des équipements supplémentaires qui ne figurent pas dans la liste (séparés par des virgules)
            </Text>
            <TextInput
              style={styles.textArea}
              value={customAmenities}
              onChangeText={setCustomAmenities}
              placeholder="Exemple: Lave-vaisselle, Sèche-linge, Barbecue, etc."
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
          </View>
        </View>

        {/* Tarification de base — prix détaillé dans Options tarifaires (Tarification) */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Tarification de base</Text>

          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Prix par nuit (CFA)</Text>
            <Text style={[styles.input, { paddingVertical: 14, color: '#334155' }]}>
              {formData.price_per_night
                ? `${Number(formData.price_per_night).toLocaleString('fr-FR')} FCFA`
                : 'Non défini'}
            </Text>
            <TouchableOpacity
              style={{
                marginTop: 10,
                backgroundColor: '#2563eb',
                borderRadius: 10,
                paddingVertical: 12,
                alignItems: 'center',
              }}
              onPress={() =>
                (navigation as any).navigate('PropertyPricing', { propertyId })
              }
            >
              <Text style={{ color: '#fff', fontWeight: '700' }}>
                Modifier dans Options tarifaires
              </Text>
            </TouchableOpacity>
            <Text style={styles.helpText}>
              Le prix par nuit et les réductions se modifient uniquement dans Tarification.
            </Text>
          </View>
          
          {renderInputField(
            'Frais de ménage (CFA)',
            'cleaning_fee',
            formData.cleaning_fee,
            'Frais de ménage',
            'numeric'
          )}
          
          {/* Ménage gratuit */}
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Ménage gratuit à partir de (nombre de jours)</Text>
            <TextInput
              style={styles.input}
              value={formData.free_cleaning_min_days}
              onChangeText={(text) => handleInputChange('free_cleaning_min_days', text)}
              placeholder="Ex: 7 (ménage gratuit dès 7 jours de séjour)"
              keyboardType="numeric"
            />
            <Text style={styles.helpText}>
              Si vous proposez un ménage gratuit à partir d'un certain nombre de jours, indiquez le seuil ici
            </Text>
          </View>
          
          {renderInputField(
            'Nuitées minimum',
            'minimum_nights',
            formData.minimum_nights,
            'Nombre de nuits minimum',
            'numeric'
          )}
        </View>

        {/* Paramètres de réservation */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Paramètres de réservation</Text>
          
          {renderSwitchField(
            'Réservation automatique',
            'auto_booking',
            formData.auto_booking,
            'Accepter automatiquement les réservations sans validation manuelle'
          )}

          {!isCohostEditor && renderSwitchField(
            'Autoriser le paiement partiel',
            'allow_partial_payment',
            formData.allow_partial_payment,
            "Permettre au voyageur de payer 50% à la réservation et le reste à l'arrivée auprès de vous"
          )}
        </View>

        {/* Politique d'annulation */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Politique d'annulation</Text>
          <Text style={[styles.switchDescription, { marginBottom: 12 }]}>
            Conditions appliquées en cas d'annulation par le voyageur
          </Text>
          {CANCELLATION_POLICIES.map((policy) => (
            <TouchableOpacity
              key={policy.value}
              style={[
                styles.cancellationOption,
                formData.cancellation_policy === policy.value && styles.cancellationOptionSelected,
              ]}
              onPress={() => handleInputChange('cancellation_policy', policy.value)}
            >
              <View style={styles.cancellationOptionHeader}>
                <Text
                  style={[
                    styles.cancellationOptionLabel,
                    formData.cancellation_policy === policy.value && styles.cancellationOptionLabelSelected,
                  ]}
                >
                  {policy.label}
                </Text>
                {formData.cancellation_policy === policy.value && (
                  <Ionicons name="checkmark-circle" size={20} color="#2E7D32" />
                )}
              </View>
              <Text style={styles.cancellationOptionDescription}>{policy.description}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Bouton de sauvegarde */}
        <View style={styles.saveSection}>
          <TouchableOpacity
            style={[styles.saveButtonLarge, saving && styles.saveButtonDisabled]}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Ionicons name="save-outline" size={20} color="#fff" />
                <Text style={styles.saveButtonLargeText}>Sauvegarder les modifications</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Modal Galerie d'images */}
      {renderImageGalleryModal()}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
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
    paddingHorizontal: 10,
    paddingVertical: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  headerButton: {
    padding: 8,
    minWidth: 40,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: 10,
  },
  saveButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    backgroundColor: '#2E7D32',
    minWidth: 80,
  },
  saveButtonText: {
    fontSize: 12,
    color: '#fff',
    fontWeight: '600',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 20,
  },
  section: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 20,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  sectionSubtitle: {
    fontSize: 14,
    color: '#666',
    marginBottom: 16,
  },
  switchDescription: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  cancellationOption: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#e5e7eb',
    marginBottom: 10,
  },
  cancellationOptionSelected: {
    borderColor: '#2E7D32',
    backgroundColor: '#f0fdf4',
  },
  cancellationOptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  cancellationOptionLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#374151',
  },
  cancellationOptionLabelSelected: {
    color: '#2E7D32',
  },
  cancellationOptionDescription: {
    fontSize: 13,
    color: '#6b7280',
    lineHeight: 18,
  },
  amenitiesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  amenityItem: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginBottom: 8,
  },
  amenityItemSelected: {
    backgroundColor: '#e67e22',
    borderColor: '#e67e22',
  },
  amenityText: {
    fontSize: 14,
    color: '#374151',
  },
  amenityTextSelected: {
    color: '#fff',
  },
  customAmenitiesSection: {
    marginTop: 20,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: '#e9ecef',
  },
  textArea: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#333',
    backgroundColor: '#fff',
    minHeight: 100,
    textAlignVertical: 'top',
    marginTop: 8,
  },
  hint: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
    marginBottom: 8,
  },
  inputGroup: {
    marginBottom: 20,
  },
  inputLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontSize: 16,
    color: '#333',
    backgroundColor: '#fff',
  },
  switchGroup: {
    marginBottom: 20,
  },
  switchHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  switchLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    flex: 1,
  },
  switchDescription: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
  },
  helpText: {
    fontSize: 12,
    color: '#999',
    marginTop: 4,
    fontStyle: 'italic',
  },
  selectContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  selectOption: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    backgroundColor: '#fff',
  },
  selectOptionActive: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  selectOptionText: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  selectOptionTextActive: {
    color: '#fff',
  },
  saveSection: {
    marginTop: 20,
    marginBottom: 40,
    paddingHorizontal: 20,
  },
  saveButtonLarge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2E7D32',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 12,
    gap: 10,
    width: '100%',
  },
  saveButtonDisabled: {
    backgroundColor: '#ccc',
  },
  saveButtonLargeText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: 'bold',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#666',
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
    marginBottom: 24,
  },
  backButton: {
    backgroundColor: '#2E7D32',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  backButtonText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '600',
  },
  // Styles pour les photos
  photoScroll: {
    flexGrow: 0,
  },
  photoContainer: {
    width: 150,
    height: 150,
    marginRight: 10,
    borderRadius: 8,
    position: 'relative',
  },
  photoTouchable: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  photo: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  imageClickIndicator: {
    position: 'absolute',
    bottom: 40,
    right: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    borderRadius: 20,
    padding: 6,
  },
  removePhotoButton: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 12,
  },
  categoryButton: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 4,
    minHeight: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  categoryButtonVideo: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
  },
  categoryText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
  mainPhotoBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  mainPhotoBadgeText: {
    color: '#FFD700',
    fontSize: 10,
    fontWeight: '600',
  },
  photoActionsContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    gap: 4,
    padding: 4,
  },
  setMainPhotoButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  addPhotoButton: {
    width: 150,
    height: 150,
    borderWidth: 2,
    borderColor: '#e0e0e0',
    borderStyle: 'dashed',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  addVideoButtonEdit: {
    borderColor: '#cbd5e1',
  },
  addPhotoButtonText: {
    color: '#999',
    fontSize: 12,
    marginTop: 5,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '50%',
    paddingTop: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  categoryOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  categoryOptionText: {
    flex: 1,
    fontSize: 16,
    color: '#333',
    marginLeft: 12,
  },
  galleryModalContainer: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
  },
  galleryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
  },
  galleryTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
    marginRight: 16,
  },
  galleryCloseButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  galleryImageContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  galleryScrollView: {
    flex: 1,
  },
  galleryScrollContent: {
    alignItems: 'center',
  },
  galleryImageWrapper: {
    width: SCREEN_WIDTH,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  galleryImage: {
    width: SCREEN_WIDTH,
    height: '100%',
  },
  galleryNavButton: {
    position: 'absolute',
    top: '50%',
    transform: [{ translateY: -20 }],
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  galleryNavButtonLeft: {
    left: 16,
  },
  galleryNavButtonRight: {
    right: 16,
  },
  galleryFooter: {
    padding: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
    alignItems: 'center',
  },
  galleryCounter: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  galleryCounterText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default EditPropertyScreen;


