import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  Modal,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, CommonActions } from '@react-navigation/native';
import { useVehicles } from '../hooks/useVehicles';
import { useAuth } from '../services/AuthContext';
import { VehicleType, TransmissionType, FuelType } from '../types';
import CitySearchInputModal from '../components/CitySearchInputModal';
import { isLocationUuid, matchLocationNearCoords } from '../lib/geolocation';
import { useLanguage } from '../contexts/LanguageContext';
import { supabase } from '../services/supabase';
import DateTimePicker from '@react-native-community/datetimepicker';
import VehicleBrandAutocomplete from '../components/VehicleBrandAutocomplete';
import MediaThumb from '../components/MediaThumb';
import { uploadPropertyMediaToStorage } from '../lib/uploadPropertyMedia';
import { isMediaRowVideo, normalizeHostMediaRows } from '../utils/media';
import AdminCreateForUserPanel, { AdminTargetUser } from '../components/admin/AdminCreateForUserPanel';
import { PRESET_VEHICLE_FEATURE_CODES, vehicleFeatureLabel } from '../catalog/vehicleFeatureCatalog';
import { HostNetPriceHint } from '../components/HostNetPriceHint';

const MAX_VEHICLE_VIDEOS = 5;

const VEHICLE_TYPES: { value: VehicleType; label: string }[] = [
  { value: 'car', label: 'Voiture' },
  { value: 'suv', label: 'SUV' },
  { value: 'van', label: 'Van' },
  { value: 'truck', label: 'Camion' },
  { value: 'motorcycle', label: 'Moto' },
  { value: 'scooter', label: 'Scooter' },
  { value: 'bicycle', label: 'Vélo' },
  { value: 'other', label: 'Autre' },
];

const TRANSMISSION_TYPES: { value: TransmissionType; label: string }[] = [
  { value: 'manual', label: 'Manuelle' },
  { value: 'automatic', label: 'Automatique' },
];

const FUEL_TYPES: { value: FuelType; label: string }[] = [
  { value: 'essence', label: 'Essence' },
  { value: 'diesel', label: 'Diesel' },
  { value: 'electric', label: 'Électrique' },
  { value: 'hybrid', label: 'Hybride' },
];

const CANCELLATION_POLICIES = [
  { value: 'flexible' as const, label: 'Flexible', description: 'Remboursement intégral jusqu\'à 24h avant' },
  { value: 'moderate' as const, label: 'Modérée', description: 'Remboursement intégral jusqu\'à 5 jours avant' },
  { value: 'strict' as const, label: 'Stricte', description: 'Remboursement 50% jusqu\'à 7 jours avant' },
  { value: 'non_refundable' as const, label: 'Non remboursable', description: 'Aucun remboursement en cas d\'annulation' },
];

const COMMON_FEATURES = PRESET_VEHICLE_FEATURE_CODES;

const VEHICLE_PHOTO_CATEGORIES = [
  { value: 'exterior', label: 'Extérieur', icon: 'car-outline', color: '#2563eb' },
  { value: 'interior', label: 'Intérieur', icon: 'home-outline', color: '#059669' },
  { value: 'engine', label: 'Moteur', icon: 'settings-outline', color: '#dc2626' },
  { value: 'documents', label: 'Documents', icon: 'document-text-outline', color: '#f59e0b' },
  { value: 'other', label: 'Autre', icon: 'camera-outline', color: '#7c3aed' },
];

// Fonction pour formater les dates en français
const formatDateFrench = (date: Date): string => {
  const months = [
    'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
    'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'
  ];
  const weekdays = [
    'dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'
  ];
  
  const day = date.getDate();
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  const weekday = weekdays[date.getDay()];
  
  return `${weekday} ${day} ${month} ${year}`;
};

const formatDateShortFrench = (date: Date): string => {
  const months = [
    'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
    'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'
  ];
  
  const day = date.getDate();
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  
  return `${day} ${month} ${year}`;
};

const AddVehicleScreen: React.FC = () => {
  const navigation = useNavigation();
  const { user } = useAuth();
  const { t } = useLanguage();
  const { addVehicle } = useVehicles();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCreateForEnabled, setAdminCreateForEnabled] = useState(false);
  const [adminTargetUser, setAdminTargetUser] = useState<AdminTargetUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user) {
        if (!cancelled) setIsAdmin(false);
        return;
      }
      const { data } = await supabase.rpc('is_onboarding_staff' as any);
      if (!cancelled) setIsAdmin(data === true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    vehicle_type: '' as VehicleType | '',
    brand: '',
    model: '',
    year: '',
    plate_number: '',
    seats: '5',
    transmission: '' as TransmissionType | '',
    fuel_type: '' as FuelType | '',
    mileage: '',
    location_id: '',
    location_name: '',
    price_per_day: '',
    price_per_week: '',
    price_per_month: '',
    security_deposit: '0',
    minimum_rental_days: '1',
    features: [] as string[],
    rules: [] as string[],
    ownerFullName: '',
    ownerEmail: '',
    ownerPhone: '',
    has_insurance: false,
    insurance_expiration_date: null as Date | null,
    insurance_details: '',
    with_driver: false,
    driver_fee: '',
    requires_license: true,
    min_license_years: '0',
    discount_enabled: false,
    discount_min_days: '7',
    discount_percentage: '10',
    long_stay_discount_enabled: false,
    long_stay_discount_min_days: '30',
    long_stay_discount_percentage: '20',
    // Location par heure
    hourly_rental_enabled: false,
    price_per_hour: '',
    minimum_rental_hours: '1',
    cancellation_policy: 'flexible' as 'flexible' | 'moderate' | 'strict' | 'non_refundable',
    // Location hors ville (prix par jour et par heure exigés)
    allow_out_of_town: false,
    out_of_town_mileage_unlimited: true,
    out_of_town_mileage_limit: '',
    out_of_town_price_per_day: '',
    out_of_town_price_per_hour: '',
  });

  const [selectedImages, setSelectedImages] = useState<
    Array<{ uri: string; category: string; displayOrder: number; isMain?: boolean; isVideo?: boolean }>
  >([]);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [customFeature, setCustomFeature] = useState('');
  const [customRule, setCustomRule] = useState('');
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [selectedImageForCategory, setSelectedImageForCategory] = useState<number | null>(null);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [showInsuranceDatePicker, setShowInsuranceDatePicker] = useState(false);
  const [tempInsuranceDate, setTempInsuranceDate] = useState<Date | null>(null);
  const [showLicenseYearsPicker, setShowLicenseYearsPicker] = useState(false);

  const TOTAL_VEHICLE_STEPS = 3;
  const VEHICLE_STEP_LABELS = ['Véhicule', 'Tarifs', 'Photos'] as const;
  const [guidedStep, setGuidedStep] = useState(0);

  const handleInputChange = (field: string, value: string | boolean) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const uploadVehicleMedia = async (uri: string): Promise<string | null> => {
    if (uri.startsWith('http://') || uri.startsWith('https://')) {
      return uri;
    }
    try {
      return await uploadPropertyMediaToStorage(uri);
    } catch (error: any) {
      console.error('uploadVehicleMedia:', error);
      Alert.alert('Erreur d\'upload', error?.message || 'Impossible d\'envoyer le fichier');
      return null;
    }
  };

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission requise', 'Nous avons besoin de l\'accès à vos photos.');
      return;
    }

    const remainingSlots = 30 - selectedImages.length;
    if (remainingSlots <= 0) {
      Alert.alert('Limite atteinte', 'Vous pouvez ajouter jusqu\'à 30 médias maximum (photos + vidéos).');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsMultipleSelection: true,
      selectionLimit: remainingSlots,
      quality: 0.8,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      setUploadingImages(true);
      const uploadedUrls: {
        uri: string;
        category: string;
        displayOrder: number;
        isMain: boolean;
        isVideo?: boolean;
      }[] = [];
      const suggestedCategory = 'exterior';
      const indexBefore = selectedImages.length;

      for (const asset of result.assets) {
        const publicUrl = await uploadVehicleMedia(asset.uri);
        if (publicUrl) {
          uploadedUrls.push({
            uri: publicUrl,
            category: suggestedCategory,
            displayOrder: indexBefore + uploadedUrls.length + 1,
            isMain: indexBefore === 0 && uploadedUrls.length === 0,
            isVideo: false,
          });
        }
      }
      setUploadingImages(false);

      if (uploadedUrls.length > 0) {
        setSelectedImages(prev => normalizeHostMediaRows([...prev, ...uploadedUrls]));

        if (uploadedUrls.length === 1) {
          setTimeout(() => {
            openCategoryModal(indexBefore);
          }, 500);
        } else {
          Alert.alert(
            `${uploadedUrls.length} photos ajoutées`,
            'Vous pouvez maintenant catégoriser vos photos et définir la photo principale en appuyant sur chaque photo.',
            [{ text: 'OK' }]
          );
        }
      }
    }
  };

  const pickVideo = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission requise', 'Nous avons besoin de l\'accès à vos vidéos.');
      return;
    }

    const videoCount = selectedImages.filter((i) => isMediaRowVideo(i)).length;
    if (videoCount >= MAX_VEHICLE_VIDEOS) {
      Alert.alert('Limite vidéos', `Maximum ${MAX_VEHICLE_VIDEOS} vidéos.`);
      return;
    }

    const remainingSlots = 30 - selectedImages.length;
    if (remainingSlots <= 0) {
      Alert.alert('Limite atteinte', 'Vous pouvez ajouter jusqu\'à 30 médias maximum.');
      return;
    }

    const maxPick = Math.min(remainingSlots, MAX_VEHICLE_VIDEOS - videoCount);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'videos',
      allowsMultipleSelection: true,
      selectionLimit: maxPick,
      quality: 1,
    });

    if (!result.canceled && result.assets?.length) {
      setUploadingImages(true);
      const start = selectedImages.length;
      const additions: Array<{
        uri: string;
        category: string;
        displayOrder: number;
        isMain: boolean;
        isVideo: boolean;
      }> = [];
      for (let i = 0; i < result.assets.length; i++) {
        const publicUrl = await uploadVehicleMedia(result.assets[i].uri);
        if (publicUrl) {
          additions.push({
            uri: publicUrl,
            category: 'video',
            displayOrder: start + additions.length + 1,
            isMain: false,
            isVideo: true,
          });
        }
      }
      setUploadingImages(false);
      if (additions.length > 0) {
        setSelectedImages(prev => normalizeHostMediaRows([...prev, ...additions]));
        Alert.alert(
          'Vidéo(s) ajoutée(s)',
          'La photo principale doit rester une image fixe.',
          [{ text: 'OK' }]
        );
      }
    }
  };

  const removeImage = (index: number) => {
    setSelectedImages(prev => {
      const removed = prev[index];
      const updated = prev.filter((_, i) => i !== index);
      
      // Si la photo supprimée était principale et qu'il reste des photos, définir la première comme principale
      if (removed?.isMain && updated.length > 0) {
        updated[0].isMain = true;
      }
      
      return normalizeHostMediaRows(
        updated.map((img, i) => ({
          ...img,
          displayOrder: i + 1,
        }))
      );
    });
  };

  const setMainImage = (index: number) => {
    const row = selectedImages[index];
    if (!row || isMediaRowVideo(row)) {
      Alert.alert('Photo principale', 'Choisissez une image, pas une vidéo.');
      return;
    }
    setSelectedImages(prev =>
      normalizeHostMediaRows(prev.map((img, i) => ({ ...img, isMain: i === index })))
    );
  };

  const openCategoryModal = (index: number) => {
    setSelectedImageForCategory(index);
    setShowCategoryModal(true);
  };

  const setImageCategory = (category: string) => {
    if (selectedImageForCategory !== null) {
      setSelectedImages(prev => prev.map((img, index) => 
        index === selectedImageForCategory 
          ? { ...img, category }
          : img
      ));
    }
    setShowCategoryModal(false);
    setSelectedImageForCategory(null);
  };

  const getCategoryLabel = (category: string) => {
    if (category === 'video') return '🎬 Vidéo';
    const cat = VEHICLE_PHOTO_CATEGORIES.find(c => c.value === category);
    return cat ? `${cat.icon} ${cat.label}` : '📸 Autre';
  };

  const toggleFeature = (feature: string) => {
    setFormData(prev => ({
      ...prev,
      features: prev.features.includes(feature)
        ? prev.features.filter(f => f !== feature)
        : [...prev.features, feature],
    }));
  };

  const addCustomFeature = () => {
    const trimmedFeature = customFeature.trim();
    if (trimmedFeature) {
      // Vérifier si l'équipement n'existe pas déjà
      if (formData.features.includes(trimmedFeature)) {
        Alert.alert('Attention', 'Cet équipement est déjà ajouté');
        return;
      }
      
      Keyboard.dismiss();
      setFormData(prev => ({
        ...prev,
        features: [...prev.features, trimmedFeature],
      }));
      setCustomFeature('');
    }
  };

  const addRule = () => {
    const trimmedRule = customRule.trim();
    if (trimmedRule) {
      // Vérifier si la règle n'existe pas déjà
      if (formData.rules.includes(trimmedRule)) {
        Alert.alert('Attention', 'Cette règle est déjà ajoutée');
        return;
      }
      
      Keyboard.dismiss();
      setFormData(prev => ({
        ...prev,
        rules: [...prev.rules, trimmedRule],
      }));
      setCustomRule('');
    }
  };

  const removeRule = (index: number) => {
    setFormData(prev => ({
      ...prev,
      rules: prev.rules.filter((_, i) => i !== index),
    }));
  };

  const handleLocationSelect = async (location: {
    id: string;
    name: string;
    type?: string;
    city_id?: string;
    commune?: string;
    latitude?: number;
    longitude?: number;
    fromMap?: boolean;
  }) => {
    let locationId = isLocationUuid(location.id) ? location.id : '';

    if (
      !locationId &&
      location.latitude != null &&
      location.longitude != null &&
      Number.isFinite(Number(location.latitude)) &&
      Number.isFinite(Number(location.longitude))
    ) {
      try {
        const matched = await matchLocationNearCoords({
          latitude: Number(location.latitude),
          longitude: Number(location.longitude),
        });
        if (matched?.id && isLocationUuid(matched.id)) {
          locationId = matched.id;
        }
      } catch {
        // garder le nom même sans location_id
      }
    }

    setFormData((prev) => ({
      ...prev,
      location_id: locationId,
      location_name: location.name,
    }));
    setShowLocationModal(false);
  };

  const handleLocationChange = (
    location: {
      id: string;
      name: string;
      type?: string;
      city_id?: string;
      commune?: string;
      latitude?: number;
      longitude?: number;
      fromMap?: boolean;
    } | null,
  ) => {
    if (location) {
      void handleLocationSelect(location);
    }
  };

  const loadUserProfile = async () => {
    if (!user) return;
    
    try {
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('first_name, last_name, email, phone')
        .eq('user_id', user.id)
        .single();

      if (profile && !error) {
        setFormData(prev => ({
          ...prev,
          ownerFullName: `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || prev.ownerFullName,
          ownerEmail: profile.email || prev.ownerEmail,
          ownerPhone: profile.phone || prev.ownerPhone,
        }));
      }
    } catch (error) {
      console.error('Error loading user profile:', error);
    }
  };

  useEffect(() => {
    loadUserProfile();
  }, [user]);

  const validateGuidedStep = (step: number): string | null => {
    switch (step) {
      case 0:
        if (!formData.title.trim()) return 'Veuillez saisir un titre';
        if (!formData.vehicle_type) return 'Veuillez sélectionner un type de véhicule';
        if (!formData.brand.trim()) return 'Veuillez saisir la marque';
        if (!formData.model.trim()) return 'Veuillez saisir le modèle';
        if (
          !formData.year ||
          parseInt(formData.year, 10) < 1900 ||
          parseInt(formData.year, 10) > new Date().getFullYear() + 1
        ) {
          return 'Veuillez saisir une année valide';
        }
        if (!formData.seats || parseInt(formData.seats, 10) < 1) return 'Nombre de places invalide';
        if (!formData.location_name) return 'Veuillez sélectionner une localisation';
        return null;
      case 1:
        if (!formData.price_per_day || parseFloat(formData.price_per_day) <= 0) {
          if (
            !formData.hourly_rental_enabled ||
            !formData.price_per_hour ||
            parseFloat(formData.price_per_hour) <= 0
          ) {
            return 'Indiquez un prix par jour, ou activez la location à l’heure avec un prix horaire';
          }
        }
        if (formData.hourly_rental_enabled) {
          if (!formData.price_per_hour || parseFloat(formData.price_per_hour) <= 0) {
            return 'Veuillez saisir un prix par heure valide';
          }
          if (!formData.minimum_rental_hours || parseInt(formData.minimum_rental_hours, 10) < 1) {
            return 'La durée minimum par heure doit être d’au moins 1 heure';
          }
        }
        if (formData.allow_out_of_town) {
          if (!formData.out_of_town_price_per_day || parseInt(formData.out_of_town_price_per_day, 10) <= 0) {
            return 'Prix par jour hors ville obligatoire';
          }
          if (!formData.out_of_town_price_per_hour || parseInt(formData.out_of_town_price_per_hour, 10) <= 0) {
            return 'Prix par heure hors ville obligatoire';
          }
        }
        if (!formData.has_insurance) {
          return 'Assurance obligatoire : cochez « Véhicule assuré » et renseignez les informations';
        }
        if (!formData.insurance_expiration_date) return 'Veuillez renseigner la date d’expiration de l’assurance';
        if (formData.insurance_expiration_date < new Date()) {
          return 'La date d’expiration de l’assurance ne peut pas être dans le passé';
        }
        return null;
      case 2:
        if (selectedImages.length === 0) return 'Ajoutez au moins une photo ou une vidéo';
        if (!selectedImages.some((img) => !isMediaRowVideo(img))) {
          return 'Ajoutez au moins une image pour la vignette du véhicule';
        }
        return null;
      default:
        return null;
    }
  };

  const goNextStep = () => {
    const err = validateGuidedStep(guidedStep);
    if (err) {
      Alert.alert('Étape incomplète', err);
      return;
    }
    Keyboard.dismiss();
    setGuidedStep((s) => Math.min(TOTAL_VEHICLE_STEPS - 1, s + 1));
  };

  const goPrevStep = () => {
    Keyboard.dismiss();
    setGuidedStep((s) => Math.max(0, s - 1));
  };

  const handleSubmit = async () => {
    if (!user) {
      Alert.alert('Connexion requise', 'Vous devez être connecté pour soumettre une candidature.');
      return;
    }

    if (adminCreateForEnabled && !adminTargetUser) {
      Alert.alert(
        'Utilisateur cible requis',
        "Vérifiez d'abord l'email ou le numéro de téléphone du propriétaire.",
      );
      return;
    }

    // Validation
    if (!formData.title.trim()) {
      Alert.alert('Erreur', 'Veuillez saisir un titre');
      return;
    }
    if (!formData.vehicle_type) {
      Alert.alert('Erreur', 'Veuillez sélectionner un type de véhicule');
      return;
    }
    if (!formData.brand.trim()) {
      Alert.alert('Erreur', 'Veuillez saisir la marque');
      return;
    }
    if (!formData.model.trim()) {
      Alert.alert('Erreur', 'Veuillez saisir le modèle');
      return;
    }
    if (!formData.year || parseInt(formData.year) < 1900 || parseInt(formData.year) > new Date().getFullYear() + 1) {
      Alert.alert('Erreur', 'Veuillez saisir une année valide');
      return;
    }
    // Validation: au moins prix par jour OU (location par heure activée avec prix par heure)
    if (!formData.price_per_day || parseFloat(formData.price_per_day) <= 0) {
      if (!formData.hourly_rental_enabled || !formData.price_per_hour || parseFloat(formData.price_per_hour) <= 0) {
        Alert.alert('Erreur', 'Veuillez saisir un prix par jour valide, ou activer la location par heure avec un prix par heure');
        return;
      }
    }
    
    // Si location par heure activée, valider le prix par heure
    if (formData.hourly_rental_enabled) {
      if (!formData.price_per_hour || parseFloat(formData.price_per_hour) <= 0) {
        Alert.alert('Erreur', 'Veuillez saisir un prix par heure valide');
        return;
      }
      if (!formData.minimum_rental_hours || parseInt(formData.minimum_rental_hours) < 1) {
        Alert.alert('Erreur', 'La durée minimum de location par heure doit être d\'au moins 1 heure');
        return;
      }
    }
    if (!formData.location_name) {
      Alert.alert('Erreur', 'Veuillez sélectionner une localisation');
      return;
    }
    if (formData.allow_out_of_town) {
      if (!formData.out_of_town_price_per_day || parseInt(formData.out_of_town_price_per_day, 10) <= 0) {
        Alert.alert('Erreur', 'Veuillez saisir le prix par jour hors ville (obligatoire)');
        return;
      }
      if (!formData.out_of_town_price_per_hour || parseInt(formData.out_of_town_price_per_hour, 10) <= 0) {
        Alert.alert('Erreur', 'Veuillez saisir le prix par heure hors ville (obligatoire)');
        return;
      }
    }
    if (selectedImages.length === 0) {
      Alert.alert('Erreur', 'Veuillez ajouter au moins une photo ou une vidéo');
      return;
    }
    if (!selectedImages.some((img) => !isMediaRowVideo(img))) {
      Alert.alert('Erreur', 'Ajoutez au moins une image pour la vignette du véhicule.');
      return;
    }
    if (!formData.has_insurance) {
      Alert.alert(
        'Assurance requise',
        'Nous acceptons uniquement les véhicules possédant une assurance valide. Veuillez cocher la case "Véhicule assuré" et renseigner les informations d\'assurance.',
        [{ text: 'OK' }]
      );
      return;
    }
    if (formData.has_insurance && !formData.insurance_expiration_date) {
      Alert.alert('Erreur', 'Veuillez renseigner la date d\'expiration de l\'assurance');
      return;
    }
    if (formData.has_insurance && formData.insurance_expiration_date && formData.insurance_expiration_date < new Date()) {
      Alert.alert('Erreur', 'La date d\'expiration de l\'assurance ne peut pas être dans le passé');
      return;
    }

    // Ensure all selected images have been uploaded and have public URLs
    const imagesToUpload = selectedImages.filter(img => !img.uri.startsWith('http'));
    if (imagesToUpload.length > 0) {
      console.log('⚠️ [AddVehicleScreen] Images non uploadées:', imagesToUpload.length);
      Alert.alert('Images non uploadées', 'Veuillez attendre que toutes les images soient uploadées avant de soumettre.');
      return;
    }

    console.log('📸 [AddVehicleScreen] Toutes les images sont uploadées:', selectedImages.length);

    // Get user profile info
    console.log('👤 [AddVehicleScreen] Récupération du profil utilisateur...');
    const { data: profile } = await supabase
      .from('profiles')
      .select('first_name, last_name, email, phone')
      .eq('user_id', user.id)
      .single();
    console.log('✅ [AddVehicleScreen] Profil récupéré:', profile ? 'OK' : 'NULL');

    // Préparer les données pour la table vehicles (comme sur le site web)
    const vehiclePayload: Partial<any> = {
      vehicle_type: formData.vehicle_type,
      brand: formData.brand.trim(),
      model: formData.model.trim(),
      year: parseInt(formData.year),
      plate_number: formData.plate_number.trim() || undefined,
      seats: parseInt(formData.seats) || 5,
      transmission: formData.transmission || undefined,
      fuel_type: formData.fuel_type || undefined,
      mileage: formData.mileage ? parseInt(formData.mileage) : undefined,
      location_id: formData.location_id || undefined,
      price_per_day: parseInt(formData.price_per_day),
      price_per_week: formData.price_per_week ? parseInt(formData.price_per_week) : undefined,
      price_per_month: formData.price_per_month ? parseInt(formData.price_per_month) : undefined,
      security_deposit: parseInt(formData.security_deposit) || 0,
      minimum_rental_days: parseInt(formData.minimum_rental_days) || 1,
      hourly_rental_enabled: formData.hourly_rental_enabled,
      price_per_hour: formData.hourly_rental_enabled && formData.price_per_hour ? parseInt(formData.price_per_hour) : undefined,
      minimum_rental_hours: formData.hourly_rental_enabled ? parseInt(formData.minimum_rental_hours) || 1 : undefined,
      title: formData.title.trim(),
      description: formData.description.trim(),
      features: formData.features,
      rules: formData.rules,
      images: selectedImages.map(img => img.uri),
      // Passer les informations sur les photos (isMain, category, displayOrder)
      photos: selectedImages.map((img, index) => {
        const vid = isMediaRowVideo(img);
        return {
          uri: img.uri,
          category: vid ? 'video' : img.category,
          displayOrder: img.displayOrder,
          isMain: vid ? false : Boolean(img.isMain),
          isVideo: vid,
        };
      }),
      has_insurance: formData.has_insurance,
      insurance_details: formData.insurance_details || undefined,
      insurance_expiration_date: formData.insurance_expiration_date && formData.insurance_expiration_date instanceof Date 
        ? formData.insurance_expiration_date.toISOString() 
        : (formData.insurance_expiration_date ? String(formData.insurance_expiration_date) : undefined),
      with_driver: formData.with_driver,
      driver_fee: formData.with_driver && formData.driver_fee ? parseInt(formData.driver_fee) : 0,
      requires_license: formData.requires_license,
      min_license_years: parseInt(formData.min_license_years) || 0,
      discount_enabled: formData.discount_enabled,
      discount_min_days: formData.discount_enabled ? parseInt(formData.discount_min_days) || 7 : undefined,
      discount_percentage: formData.discount_enabled ? parseInt(formData.discount_percentage) || 10 : undefined,
      long_stay_discount_enabled: formData.long_stay_discount_enabled,
      long_stay_discount_min_days: formData.long_stay_discount_enabled ? parseInt(formData.long_stay_discount_min_days) || 30 : undefined,
      long_stay_discount_percentage: formData.long_stay_discount_enabled ? parseInt(formData.long_stay_discount_percentage) || 20 : undefined,
      cancellation_policy: formData.cancellation_policy || 'flexible',
      allow_out_of_town: formData.allow_out_of_town,
      out_of_town_mileage_limit: formData.allow_out_of_town && !formData.out_of_town_mileage_unlimited && formData.out_of_town_mileage_limit
        ? parseInt(formData.out_of_town_mileage_limit) : null,
      out_of_town_price_per_day: formData.allow_out_of_town && formData.out_of_town_price_per_day ? parseInt(formData.out_of_town_price_per_day) : null,
      out_of_town_price_per_hour: formData.allow_out_of_town && formData.out_of_town_price_per_hour ? parseInt(formData.out_of_town_price_per_hour) : null,
    };

    setIsSubmitting(true);
    try {
      if (adminCreateForEnabled && adminTargetUser) {
        const { photos: _photos, ...vehicleInsert } = vehiclePayload;
        const { data: newVehicle, error: insErr } = await supabase
          .from('vehicles')
          .insert({
            ...vehicleInsert,
            owner_id: adminTargetUser.user_id,
            is_approved: true,
            approval_status: 'approved',
            created_by_admin_id: user.id,
            created_for_user_id: adminTargetUser.user_id,
          } as any)
          .select()
          .single();
        if (insErr) throw insErr;

        if (newVehicle && selectedImages.length > 0) {
          const photoInserts = selectedImages.map((img, index) => {
            const vid = isMediaRowVideo(img);
            const isMain =
              !vid &&
              (Boolean(img.isMain) ||
                (index === 0 && !selectedImages.some((p) => p.isMain && !isMediaRowVideo(p))));
            return {
              vehicle_id: newVehicle.id,
              url: img.uri,
              category: vid ? 'video' : img.category || 'exterior',
              display_order: img.displayOrder ?? index,
              is_main: isMain,
            };
          });
          await supabase.from('vehicle_photos').insert(photoInserts);
        }

        const createdForName = adminTargetUser.full_name;
        const createdTitle = formData.title.trim();
        const targetUserId = adminTargetUser.user_id;

        navigation.dispatch(
          CommonActions.reset({
            index: 0,
            routes: [
              {
                name: 'Home',
                state: { index: 0, routes: [{ name: 'HomeTab' }] },
              },
            ],
          }),
        );

        void (async () => {
          try {
            const { data: prof } = await supabase
              .from('profiles')
              .select('email, first_name')
              .eq('user_id', targetUserId)
              .maybeSingle();
            if (prof?.email) {
              await supabase.functions.invoke('send-email', {
                body: {
                  type: 'asset_assigned_by_admin',
                  to: prof.email,
                  data: {
                    firstName: prof.first_name || createdForName.split(' ')[0],
                    assetKind: 'vehicle',
                    assetTitle: createdTitle,
                    siteUrl: 'https://akwahome.com',
                  },
                },
              });
            }
          } catch (notifyErr) {
            console.error('Notification asset_assigned échouée:', notifyErr);
          }
        })();

        return;
      }

      console.log('🚀 [AddVehicleScreen] Soumission du véhicule...', { vehiclePayload });
      const result = await addVehicle(vehiclePayload);
      console.log('✅ [AddVehicleScreen] Résultat:', result);

      if (result.success) {
        Alert.alert(
          'Véhicule soumis',
          'Votre véhicule a été soumis avec succès !\n\nIl sera examiné par un administrateur et vous serez notifié une fois approuvé.',
          [
            {
              text: 'OK',
              onPress: () => {
                if (navigation.canGoBack()) {
                  navigation.goBack();
                } else {
                  navigation.navigate('MyVehicles' as never);
                }
              },
            },
          ]
        );
      } else {
        console.error('❌ [AddVehicleScreen] Erreur:', result.error);
        Alert.alert('Erreur', result.error || 'Une erreur est survenue lors de l\'ajout du véhicule');
      }
    } catch (error: any) {
      console.error('❌ [AddVehicleScreen] Exception:', error);
      Alert.alert('Erreur', error?.message || 'Une erreur est survenue lors de l\'ajout du véhicule');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <View style={styles.header}>
          <TouchableOpacity 
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate('MyVehicles' as never);
              }
            }}
          >
            <Ionicons name="arrow-back" size={24} color="#2c3e50" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Ajouter un véhicule</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContentGuided}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {isAdmin && (
            <AdminCreateForUserPanel
              assetKind="vehicle"
              enabled={adminCreateForEnabled}
              onEnabledChange={setAdminCreateForEnabled}
              targetUser={adminTargetUser}
              onTargetUserChange={setAdminTargetUser}
            />
          )}

          <View style={styles.guidedProgressCard}>
            <Text style={styles.guidedProgressMeta}>
              Étape {guidedStep + 1} sur {TOTAL_VEHICLE_STEPS}
            </Text>
            <Text style={styles.guidedProgressTitle}>{VEHICLE_STEP_LABELS[guidedStep]}</Text>
            <View style={styles.stepDotsRow}>
              {VEHICLE_STEP_LABELS.map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.stepDot,
                    i === guidedStep && styles.stepDotActive,
                    i < guidedStep && styles.stepDotDone,
                  ]}
                />
              ))}
            </View>
          </View>

          {guidedStep === 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Informations de base</Text>
            
            <Text style={styles.label}>Titre *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Toyota Corolla 2020 - Confortable et économique"
              value={formData.title}
              onChangeText={(value) => handleInputChange('title', value)}
            />

            <Text style={styles.label}>Description</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Décrivez votre véhicule..."
              value={formData.description}
              onChangeText={(value) => handleInputChange('description', value)}
              multiline
              numberOfLines={4}
            />

            <Text style={styles.label}>Type de véhicule *</Text>
            <View style={styles.optionsGrid}>
              {VEHICLE_TYPES.map((type) => (
                <TouchableOpacity
                  key={type.value}
                  style={[
                    styles.optionButton,
                    formData.vehicle_type === type.value && styles.optionButtonSelected,
                  ]}
                  onPress={() => handleInputChange('vehicle_type', type.value)}
                >
                  <Text
                    style={[
                      styles.optionText,
                      formData.vehicle_type === type.value && styles.optionTextSelected,
                    ]}
                  >
                    {type.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Marque *</Text>
            <VehicleBrandAutocomplete
              value={formData.brand}
              onChange={(value) => handleInputChange('brand', value)}
              placeholder="Ex: Toyota"
              mode="brand"
            />

            <Text style={styles.label}>Modèle *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: Corolla"
              value={formData.model}
              onChangeText={(value) => handleInputChange('model', value)}
            />

            <Text style={styles.label}>Année *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 2020"
              value={formData.year}
              onChangeText={(value) => handleInputChange('year', value)}
              keyboardType="numeric"
            />

            <Text style={styles.label}>Plaque d'immatriculation</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: AB-123-CD"
              value={formData.plate_number}
              onChangeText={(value) => handleInputChange('plate_number', value)}
            />
          </View>
          )}

          {guidedStep === 0 && (
          <>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Caractéristiques</Text>
            
            <Text style={styles.label}>Nombre de places *</Text>
            <TextInput
              style={styles.input}
              placeholder="5"
              value={formData.seats}
              onChangeText={(value) => handleInputChange('seats', value)}
              keyboardType="numeric"
            />

            <Text style={styles.label}>Transmission</Text>
            <View style={styles.optionsRow}>
              {TRANSMISSION_TYPES.map((type) => (
                <TouchableOpacity
                  key={type.value}
                  style={[
                    styles.optionButton,
                    formData.transmission === type.value && styles.optionButtonSelected,
                  ]}
                  onPress={() => handleInputChange('transmission', type.value)}
                >
                  <Text
                    style={[
                      styles.optionText,
                      formData.transmission === type.value && styles.optionTextSelected,
                    ]}
                  >
                    {type.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Type de carburant</Text>
            <View style={styles.optionsGrid}>
              {FUEL_TYPES.map((type) => (
                <TouchableOpacity
                  key={type.value}
                  style={[
                    styles.optionButton,
                    formData.fuel_type === type.value && styles.optionButtonSelected,
                  ]}
                  onPress={() => handleInputChange('fuel_type', type.value)}
                >
                  <Text
                    style={[
                      styles.optionText,
                      formData.fuel_type === type.value && styles.optionTextSelected,
                    ]}
                  >
                    {type.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Kilométrage</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 50000"
              value={formData.mileage}
              onChangeText={(value) => handleInputChange('mileage', value)}
              keyboardType="numeric"
            />
          </View>

          {/* Localisation */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Localisation</Text>
            <TouchableOpacity
              style={styles.locationButton}
              onPress={() => setShowLocationModal(true)}
            >
              <Ionicons name="location-outline" size={20} color="#2E7D32" />
              <Text style={styles.locationText}>
                {formData.location_name || 'Sélectionner une localisation'}
              </Text>
              <Ionicons name="chevron-forward" size={20} color="#666" />
            </TouchableOpacity>
          </View>
          </>
          )}

          {guidedStep === 1 && (
          <>
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Tarification</Text>
            
            <Text style={styles.label}>Prix par jour (XOF) *</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 15000"
              value={formData.price_per_day}
              onChangeText={(value) => handleInputChange('price_per_day', value)}
              keyboardType="numeric"
            />
            <HostNetPriceHint price={formData.price_per_day} serviceType="vehicle" unit="par jour" />

            <Text style={styles.label}>Prix par semaine (XOF)</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 90000"
              value={formData.price_per_week}
              onChangeText={(value) => handleInputChange('price_per_week', value)}
              keyboardType="numeric"
            />
            <HostNetPriceHint price={formData.price_per_week} serviceType="vehicle" unit="par semaine" />

            <Text style={styles.label}>Prix par mois (XOF)</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 350000"
              value={formData.price_per_month}
              onChangeText={(value) => handleInputChange('price_per_month', value)}
              keyboardType="numeric"
            />
            <HostNetPriceHint price={formData.price_per_month} serviceType="vehicle" unit="par mois" />

            <Text style={styles.label}>Caution (XOF)</Text>
            <TextInput
              style={styles.input}
              placeholder="Ex: 50000"
              value={formData.security_deposit}
              onChangeText={(value) => handleInputChange('security_deposit', value)}
              keyboardType="numeric"
            />

            <Text style={styles.label}>Durée minimum de location (jours)</Text>
            <TextInput
              style={styles.input}
              placeholder="1"
              value={formData.minimum_rental_days}
              onChangeText={(value) => handleInputChange('minimum_rental_days', value)}
              keyboardType="numeric"
            />
          </View>

          {/* Location par heure */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Location par heure</Text>
            
            <View style={styles.checkboxContainer}>
              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => {
                  const newValue = !formData.hourly_rental_enabled;
                  setFormData(prev => ({
                    ...prev,
                    hourly_rental_enabled: newValue,
                    price_per_hour: newValue ? prev.price_per_hour : '',
                    minimum_rental_hours: newValue ? prev.minimum_rental_hours : '1',
                  }));
                }}
              >
                <View style={[
                  styles.checkbox,
                  formData.hourly_rental_enabled && styles.checkboxChecked
                ]}>
                  {formData.hourly_rental_enabled && (
                    <Ionicons name="checkmark" size={16} color="#fff" />
                  )}
                </View>
                <View style={styles.checkboxLabelContainer}>
                  <Text style={styles.checkboxLabel}>
                    Activer la location par heure
                  </Text>
                  <Text style={styles.checkboxDescription}>
                    Permettre aux locataires de louer votre véhicule à l'heure
                  </Text>
                </View>
              </TouchableOpacity>
            </View>

            {formData.hourly_rental_enabled && (
              <View style={styles.hourlySection}>
                <Text style={styles.label}>Prix par heure (XOF) *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: 5000"
                  value={formData.price_per_hour}
                  onChangeText={(value) => handleInputChange('price_per_hour', value)}
                  keyboardType="numeric"
                />
                <HostNetPriceHint price={formData.price_per_hour} serviceType="vehicle" unit="par heure" />

                <Text style={styles.label}>Durée minimum de location (heures)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="1"
                  value={formData.minimum_rental_hours}
                  onChangeText={(value) => handleInputChange('minimum_rental_hours', value)}
                  keyboardType="numeric"
                />
              </View>
            )}
          </View>

          {/* Location hors ville */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Location hors ville</Text>
            <View style={styles.checkboxContainer}>
              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => {
                  const newValue = !formData.allow_out_of_town;
                  setFormData(prev => ({
                    ...prev,
                    allow_out_of_town: newValue,
                    out_of_town_price_per_day: newValue ? prev.out_of_town_price_per_day : '',
                    out_of_town_price_per_hour: newValue ? prev.out_of_town_price_per_hour : '',
                    out_of_town_mileage_limit: newValue ? prev.out_of_town_mileage_limit : '',
                  }));
                }}
              >
                <View style={[styles.checkbox, formData.allow_out_of_town && styles.checkboxChecked]}>
                  {formData.allow_out_of_town && <Ionicons name="checkmark" size={16} color="#fff" />}
                </View>
                <View style={styles.checkboxLabelContainer}>
                  <Text style={styles.checkboxLabel}>Accepter la location hors de la ville</Text>
                  <Text style={styles.checkboxDescription}>
                    Le locataire pourra réserver pour des déplacements hors de la ville du véhicule (tarif spécial)
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
            {formData.allow_out_of_town && (
              <View style={styles.hourlySection}>
                <Text style={styles.label}>Kilométrage limite hors ville</Text>
                <View style={styles.checkboxContainer}>
                  <TouchableOpacity
                    style={styles.checkboxRow}
                    onPress={() => setFormData(prev => ({ ...prev, out_of_town_mileage_unlimited: true, out_of_town_mileage_limit: '' }))}
                  >
                    <View style={[styles.checkbox, formData.out_of_town_mileage_unlimited && styles.checkboxChecked]}>
                      {formData.out_of_town_mileage_unlimited && <Ionicons name="checkmark" size={16} color="#fff" />}
                    </View>
                    <Text style={styles.checkboxLabel}>Illimité</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.checkboxContainer}>
                  <TouchableOpacity
                    style={styles.checkboxRow}
                    onPress={() => setFormData(prev => ({ ...prev, out_of_town_mileage_unlimited: false }))}
                  >
                    <View style={[styles.checkbox, !formData.out_of_town_mileage_unlimited && styles.checkboxChecked]}>
                      {!formData.out_of_town_mileage_unlimited && <Ionicons name="checkmark" size={16} color="#fff" />}
                    </View>
                    <Text style={styles.checkboxLabel}>Limite (km)</Text>
                  </TouchableOpacity>
                </View>
                {!formData.out_of_town_mileage_unlimited && (
                  <TextInput
                    style={styles.input}
                    placeholder="Ex: 500"
                    value={formData.out_of_town_mileage_limit}
                    onChangeText={(value) => handleInputChange('out_of_town_mileage_limit', value)}
                    keyboardType="numeric"
                  />
                )}
                <Text style={styles.label}>Prix par jour hors ville (XOF) *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: 25000"
                  value={formData.out_of_town_price_per_day}
                  onChangeText={(value) => handleInputChange('out_of_town_price_per_day', value)}
                  keyboardType="numeric"
                />
                <HostNetPriceHint price={formData.out_of_town_price_per_day} serviceType="vehicle" unit="par jour hors ville" />
                <Text style={[styles.label, { marginTop: 12 }]}>Prix par heure hors ville (XOF) *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: 3000"
                  value={formData.out_of_town_price_per_hour}
                  onChangeText={(value) => handleInputChange('out_of_town_price_per_hour', value)}
                  keyboardType="numeric"
                />
                <HostNetPriceHint price={formData.out_of_town_price_per_hour} serviceType="vehicle" unit="par heure hors ville" />
              </View>
            )}
          </View>

          </>
          )}

          {guidedStep === 1 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Assurance *</Text>
            
            <TouchableOpacity
              style={styles.checkboxContainer}
              onPress={() => {
                const newValue = !formData.has_insurance;
                setFormData(prev => ({
                  ...prev,
                  has_insurance: newValue,
                  insurance_expiration_date: newValue ? prev.insurance_expiration_date : null,
                  insurance_details: newValue ? prev.insurance_details : '',
                }));
              }}
            >
              <View style={[styles.checkbox, formData.has_insurance && styles.checkboxChecked]}>
                {formData.has_insurance && (
                  <Ionicons name="checkmark" size={20} color="#fff" />
                )}
              </View>
              <View style={styles.checkboxLabelContainer}>
                <Text style={styles.checkboxLabel}>Véhicule assuré</Text>
                <Text style={styles.checkboxDescription}>
                  Ce véhicule dispose d'une assurance valide
                </Text>
              </View>
            </TouchableOpacity>

            {!formData.has_insurance && (
              <View style={styles.warningContainer}>
                <Ionicons name="warning-outline" size={20} color="#ef4444" />
                <Text style={styles.warningText}>
                  Nous acceptons uniquement les véhicules possédant une assurance valide.
                </Text>
              </View>
            )}

            {formData.has_insurance && (
              <View style={styles.insuranceDetailsContainer}>
                <Text style={styles.label}>Date d'expiration de l'assurance *</Text>
                <TouchableOpacity
                  style={styles.dateButton}
                  onPress={() => {
                    setTempInsuranceDate(formData.insurance_expiration_date || new Date());
                    setShowInsuranceDatePicker(true);
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.dateButtonIconContainer}>
                    <Ionicons name="calendar-outline" size={24} color="#2E7D32" />
                  </View>
                  <View style={styles.dateButtonTextContainer}>
                    <Text style={[styles.dateButtonLabel, !formData.insurance_expiration_date && styles.dateButtonLabelPlaceholder]}>
                      {formData.insurance_expiration_date
                        ? 'Date sélectionnée'
                        : 'Sélectionner la date'}
                    </Text>
                    <Text style={[styles.dateButtonText, !formData.insurance_expiration_date && styles.dateButtonTextPlaceholder]}>
                      {formData.insurance_expiration_date
                        ? formatDateShortFrench(formData.insurance_expiration_date)
                        : 'Appuyez pour choisir'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
                </TouchableOpacity>

                <Text style={styles.label}>Détails de l'assurance (optionnel)</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  placeholder="Ex: Assurance tous risques NSIA, valide jusqu'au..."
                  value={formData.insurance_details}
                  onChangeText={(value) => handleInputChange('insurance_details', value)}
                  multiline
                  numberOfLines={3}
                />
              </View>
            )}
          </View>
          )}

          {guidedStep === 1 && (
          <>
          {/* Options et exigences */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Options et exigences</Text>
            
            {/* Avec chauffeur */}
            <TouchableOpacity
              style={styles.checkboxContainer}
              onPress={() => handleInputChange('with_driver', !formData.with_driver)}
            >
              <View style={[styles.checkbox, formData.with_driver && styles.checkboxChecked]}>
                {formData.with_driver && (
                  <Ionicons name="checkmark" size={20} color="#fff" />
                )}
              </View>
              <View style={styles.checkboxLabelContainer}>
                <Text style={styles.checkboxLabel}>Proposé avec chauffeur</Text>
                <Text style={styles.checkboxDescription}>
                  Je peux fournir un chauffeur pour ce véhicule
                </Text>
              </View>
            </TouchableOpacity>

            {/* Surplus chauffeur */}
            {formData.with_driver && (
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Surplus chauffeur (FCFA)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex: 5000"
                  value={formData.driver_fee}
                  onChangeText={(value) => handleInputChange('driver_fee', value)}
                  keyboardType="numeric"
                />
                <Text style={styles.hintText}>
                  {
                    "Montant par jour de location. Pour les réservations à l'heure (ou les heures en plus des jours), ce surplus est appliqué au prorata (proportionnel à la durée, sur la base de 24 h = 1 jour)."
                  }
                </Text>
              </View>
            )}

            {/* Exigences de permis */}
            <View style={styles.licenseSection}>
              <TouchableOpacity
                style={styles.checkboxContainer}
                onPress={() => handleInputChange('requires_license', !formData.requires_license)}
              >
                <View style={[styles.checkbox, formData.requires_license && styles.checkboxChecked]}>
                  {formData.requires_license && (
                    <Ionicons name="checkmark" size={20} color="#fff" />
                  )}
                </View>
                <View style={styles.checkboxLabelContainer}>
                  <Text style={styles.checkboxLabel}>Permis de conduire requis</Text>
                  <Text style={styles.checkboxDescription}>
                    Le locataire doit avoir un permis de conduire valide
                  </Text>
                </View>
              </TouchableOpacity>

              {formData.requires_license && (
                <View style={styles.licenseYearsContainer}>
                  <Text style={styles.label}>Nombre minimum d'années de permis requis</Text>
                  <TouchableOpacity
                    style={styles.selectButton}
                    onPress={() => setShowLicenseYearsPicker(true)}
                  >
                    <Text style={[styles.selectButtonText, formData.min_license_years === '0' && styles.selectButtonPlaceholder]}>
                      {formData.min_license_years === '0' 
                        ? 'Sélectionner' 
                        : formData.min_license_years === '1'
                        ? '1 an minimum'
                        : `${formData.min_license_years} ans minimum`}
                    </Text>
                    <Ionicons name="chevron-down" size={20} color="#666" />
                  </TouchableOpacity>
                  <Text style={styles.hintText}>
                    Le locataire devra prouver qu'il possède son permis depuis ce nombre d'années
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Réductions automatiques */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Réductions automatiques</Text>
            <Text style={styles.sectionDescription}>
              Attirez plus de clients en offrant des réductions pour les locations longues durées
            </Text>

            {/* Réduction courte durée */}
            <View style={styles.discountCard}>
              <TouchableOpacity
                style={styles.checkboxContainer}
                onPress={() => handleInputChange('discount_enabled', !formData.discount_enabled)}
              >
                <View style={[styles.checkbox, formData.discount_enabled && styles.checkboxChecked]}>
                  {formData.discount_enabled && (
                    <Ionicons name="checkmark" size={20} color="#fff" />
                  )}
                </View>
                <View style={styles.checkboxLabelContainer}>
                  <Text style={styles.checkboxLabel}>Réduction pour locations de plusieurs jours</Text>
                  <Text style={styles.checkboxDescription}>
                    Offrez une réduction automatique pour les locations plus longues
                  </Text>
                </View>
              </TouchableOpacity>

              {formData.discount_enabled && (
                <View style={styles.discountFieldsContainer}>
                  <View style={styles.discountFieldRow}>
                    <View style={styles.discountField}>
                      <Text style={styles.label}>À partir de (jours)</Text>
                      <TextInput
                        style={styles.input}
                        placeholder="7"
                        value={formData.discount_min_days}
                        onChangeText={(value) => handleInputChange('discount_min_days', value)}
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={styles.discountField}>
                      <Text style={styles.label}>Réduction (%)</Text>
                      <TextInput
                        style={styles.input}
                        placeholder="10"
                        value={formData.discount_percentage}
                        onChangeText={(value) => handleInputChange('discount_percentage', value)}
                        keyboardType="numeric"
                      />
                    </View>
                  </View>
                </View>
              )}
            </View>

            {/* Réduction longue durée */}
            <View style={[styles.discountCard, styles.longStayDiscountCard]}>
              <TouchableOpacity
                style={styles.checkboxContainer}
                onPress={() => handleInputChange('long_stay_discount_enabled', !formData.long_stay_discount_enabled)}
              >
                <View style={[styles.checkbox, formData.long_stay_discount_enabled && styles.checkboxChecked]}>
                  {formData.long_stay_discount_enabled && (
                    <Ionicons name="checkmark" size={20} color="#fff" />
                  )}
                </View>
                <View style={styles.checkboxLabelContainer}>
                  <Text style={styles.checkboxLabel}>Réduction longue durée (mensuelle)</Text>
                  <Text style={styles.checkboxDescription}>
                    Offrez une réduction supplémentaire pour les locations mensuelles
                  </Text>
                </View>
              </TouchableOpacity>

              {formData.long_stay_discount_enabled && (
                <View style={styles.discountFieldsContainer}>
                  <View style={styles.discountFieldRow}>
                    <View style={styles.discountField}>
                      <Text style={styles.label}>À partir de (jours)</Text>
                      <TextInput
                        style={styles.input}
                        placeholder="30"
                        value={formData.long_stay_discount_min_days}
                        onChangeText={(value) => handleInputChange('long_stay_discount_min_days', value)}
                        keyboardType="numeric"
                      />
                    </View>
                    <View style={styles.discountField}>
                      <Text style={styles.label}>Réduction (%)</Text>
                      <TextInput
                        style={styles.input}
                        placeholder="20"
                        value={formData.long_stay_discount_percentage}
                        onChangeText={(value) => handleInputChange('long_stay_discount_percentage', value)}
                        keyboardType="numeric"
                      />
                    </View>
                  </View>
                </View>
              )}
            </View>
          </View>

          </>
          )}

          {guidedStep === 2 && (
          <>
          {/* Photos */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Photos et vidéos *</Text>
            <Text style={styles.sectionSubtitle}>
              Au moins une image pour la vignette ; jusqu&apos;à {MAX_VEHICLE_VIDEOS} vidéos.
            </Text>
            <TouchableOpacity 
              style={styles.addPhotoButton} 
              onPress={pickImage}
              disabled={uploadingImages}
            >
              {uploadingImages ? (
                <ActivityIndicator color="#2E7D32" />
              ) : (
                <>
                  <Ionicons name="camera-outline" size={24} color="#2E7D32" />
                  <Text style={styles.addPhotoText}>Ajouter des photos</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.addPhotoButton, styles.addVideoButtonOutline]}
              onPress={pickVideo}
              disabled={uploadingImages}
            >
              <Ionicons name="videocam-outline" size={24} color="#2563eb" />
              <Text style={[styles.addPhotoText, styles.addVideoButtonText]}>Ajouter une vidéo</Text>
            </TouchableOpacity>
            {selectedImages.length > 0 && (
              <View style={styles.imagesContainer}>
                {selectedImages.map((img, index) => (
                  <TouchableOpacity
                    key={index}
                    style={styles.imageWrapper}
                    onPress={() => !isMediaRowVideo(img) && openCategoryModal(index)}
                    disabled={isMediaRowVideo(img)}
                  >
                    <MediaThumb
                      uri={img.uri}
                      isVideo={isMediaRowVideo(img)}
                      style={styles.image}
                      resizeMode="cover"
                    />
                    <TouchableOpacity
                      style={styles.removeImageButton}
                      onPress={() => removeImage(index)}
                    >
                      <Ionicons name="close-circle" size={24} color="#e74c3c" />
                    </TouchableOpacity>
                    {img.isMain && !isMediaRowVideo(img) && (
                      <View style={styles.mainPhotoBadge}>
                        <Ionicons name="star" size={14} color="#FFD700" />
                        <Text style={styles.mainPhotoBadgeText}>Principale</Text>
                      </View>
                    )}
                    <View style={styles.categoryBadge}>
                      <Text style={styles.categoryBadgeText}>{getCategoryLabel(img.category)}</Text>
                    </View>
                    {!img.isMain && !isMediaRowVideo(img) && (
                      <TouchableOpacity
                        style={styles.setMainButton}
                        onPress={() => setMainImage(index)}
                      >
                        <Ionicons name="star-outline" size={16} color="#fff" />
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          {/* Équipements */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Équipements</Text>
            <View style={styles.featuresContainer}>
              {COMMON_FEATURES.map((feature) => (
                <TouchableOpacity
                  key={feature}
                  style={[
                    styles.featureTag,
                    formData.features.includes(feature) && styles.featureTagSelected,
                  ]}
                  onPress={() => toggleFeature(feature)}
                >
                  <Text
                    style={[
                      styles.featureText,
                      formData.features.includes(feature) && styles.featureTextSelected,
                    ]}
                  >
                    {vehicleFeatureLabel(feature, t)}
                  </Text>
                  {formData.features.includes(feature) && (
                    <Ionicons name="checkmark" size={16} color="#2E7D32" />
                  )}
                </TouchableOpacity>
              ))}
              {/* Afficher les équipements personnalisés */}
              {formData.features
                .filter(f => !(COMMON_FEATURES as readonly string[]).includes(f))
                .map((feature, index) => (
                  <TouchableOpacity
                    key={`custom-${index}`}
                    style={[styles.featureTag, styles.featureTagCustom]}
                    onPress={() => toggleFeature(feature)}
                  >
                    <Text style={[styles.featureText, styles.featureTextSelected]}>
                      {vehicleFeatureLabel(feature, t)}
                    </Text>
                    <Ionicons name="checkmark" size={16} color="#2E7D32" />
                  </TouchableOpacity>
                ))}
            </View>
            <View style={styles.customInputRow}>
              <TextInput
                style={[styles.input, styles.customInput]}
                placeholder="Ajouter un équipement personnalisé"
                value={customFeature}
                onChangeText={setCustomFeature}
                onSubmitEditing={addCustomFeature}
                returnKeyType="done"
              />
              <TouchableOpacity 
                style={[styles.addButton, !customFeature.trim() && styles.addButtonDisabled]} 
                onPress={addCustomFeature}
                disabled={!customFeature.trim()}
              >
                <Ionicons name="add" size={20} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Règles */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Règles de location</Text>
            {formData.rules.map((rule, index) => (
              <View key={index} style={styles.ruleItem}>
                <Text style={styles.ruleText}>{rule}</Text>
                <TouchableOpacity onPress={() => removeRule(index)}>
                  <Ionicons name="close-circle" size={20} color="#e74c3c" />
                </TouchableOpacity>
              </View>
            ))}
            <View style={styles.customInputRow}>
              <TextInput
                style={[styles.input, styles.customInput]}
                placeholder="Ajouter une règle"
                value={customRule}
                onChangeText={setCustomRule}
                onSubmitEditing={addRule}
                returnKeyType="done"
              />
              <TouchableOpacity 
                style={[styles.addButton, !customRule.trim() && styles.addButtonDisabled]} 
                onPress={addRule}
                disabled={!customRule.trim()}
              >
                <Ionicons name="add" size={20} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Politique d'annulation */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Politique d'annulation</Text>
            <Text style={styles.sectionSubtitle}>Conditions appliquées en cas d'annulation par le locataire</Text>
            {CANCELLATION_POLICIES.map((policy) => (
              <TouchableOpacity
                key={policy.value}
                style={[
                  styles.cancellationOption,
                  formData.cancellation_policy === policy.value && styles.cancellationOptionSelected,
                ]}
                onPress={() => handleInputChange('cancellation_policy', policy.value)}
                activeOpacity={0.7}
              >
                <View style={styles.cancellationOptionHeader}>
                  <Text style={[
                    styles.cancellationOptionLabel,
                    formData.cancellation_policy === policy.value && styles.cancellationOptionLabelSelected,
                  ]}>
                    {policy.label}
                  </Text>
                  {formData.cancellation_policy === policy.value && (
                    <Ionicons name="checkmark-circle" size={22} color="#2563eb" />
                  )}
                </View>
                <Text style={styles.cancellationOptionDescription}>{policy.description}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.finalStepHint}>
            Vérifiez vos informations puis appuyez sur « Publier » ci-dessous.
          </Text>
          </>
          )}
        </ScrollView>

        <View style={styles.guidedFooter}>
          <TouchableOpacity
            style={[styles.guidedNavBtn, styles.guidedNavBtnOutline, guidedStep === 0 && styles.guidedNavBtnDisabled]}
            onPress={goPrevStep}
            disabled={guidedStep === 0}
          >
            <Text style={[styles.guidedNavBtnOutlineText, guidedStep === 0 && styles.guidedNavBtnTextDisabled]}>
              Précédent
            </Text>
          </TouchableOpacity>
          {guidedStep < TOTAL_VEHICLE_STEPS - 1 ? (
            <TouchableOpacity style={[styles.guidedNavBtn, styles.guidedNavBtnPrimary]} onPress={goNextStep}>
              <Text style={styles.guidedNavBtnPrimaryText}>Suivant</Text>
              <Ionicons name="arrow-forward" size={18} color="#fff" />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.guidedNavBtn, styles.guidedNavBtnPrimary, isSubmitting && styles.guidedNavBtnDisabled]}
              onPress={handleSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.guidedNavBtnPrimaryText}>Publier</Text>
                  <Ionicons name="checkmark-circle" size={20} color="#fff" />
                </>
              )}
            </TouchableOpacity>
          )}
        </View>

        {/* Modal assurance (hors ScrollView pour éviter les soucis de montage entre étapes) */}
        <Modal
          visible={showInsuranceDatePicker}
          transparent
          animationType="slide"
          onRequestClose={() => setShowInsuranceDatePicker(false)}
        >
          <View style={styles.dateModalOverlay}>
            <View style={styles.dateModalContent}>
              <View style={styles.dateModalHeader}>
                <Text style={styles.dateModalTitle}>Date d&apos;expiration de l&apos;assurance</Text>
                <TouchableOpacity
                  onPress={() => setShowInsuranceDatePicker(false)}
                  style={styles.dateModalCloseButton}
                >
                  <Ionicons name="close" size={24} color="#666" />
                </TouchableOpacity>
              </View>

              <View style={styles.datePickerContainer}>
                <Text style={styles.datePickerHint}>
                  Sélectionnez la date d&apos;expiration de votre assurance
                </Text>
                {tempInsuranceDate && (
                  <View style={styles.selectedDatePreview}>
                    <Ionicons name="calendar" size={20} color="#2E7D32" />
                    <Text style={styles.selectedDateText}>
                      {formatDateFrench(tempInsuranceDate)}
                    </Text>
                  </View>
                )}
                <DateTimePicker
                  value={tempInsuranceDate || formData.insurance_expiration_date || new Date()}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  minimumDate={new Date()}
                  onChange={(event, selectedDate) => {
                    if (Platform.OS === 'android') {
                      setShowInsuranceDatePicker(false);
                      if (selectedDate) {
                        setFormData(prev => ({
                          ...prev,
                          insurance_expiration_date: selectedDate,
                        }));
                      }
                    } else if (Platform.OS === 'ios' && selectedDate) {
                      setTempInsuranceDate(selectedDate);
                    }
                  }}
                  style={styles.datePicker}
                />
              </View>

              {Platform.OS === 'ios' && (
                <View style={styles.dateModalFooter}>
                  <TouchableOpacity
                    style={styles.dateModalCancelButton}
                    onPress={() => {
                      setTempInsuranceDate(null);
                      setShowInsuranceDatePicker(false);
                    }}
                  >
                    <Text style={styles.dateModalCancelText}>Annuler</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.dateModalConfirmButton}
                    onPress={() => {
                      if (tempInsuranceDate) {
                        setFormData(prev => ({
                          ...prev,
                          insurance_expiration_date: tempInsuranceDate,
                        }));
                      }
                      setTempInsuranceDate(null);
                      setShowInsuranceDatePicker(false);
                    }}
                  >
                    <Text style={styles.dateModalConfirmText}>Confirmer</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </Modal>

        <CitySearchInputModal
          visible={showLocationModal}
          onClose={() => setShowLocationModal(false)}
          onChange={handleLocationChange}
          onSelect={handleLocationSelect}
        />

        {/* Modal de catégorisation des photos */}
        {showCategoryModal && selectedImageForCategory !== null && (
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Catégoriser la photo</Text>
                <TouchableOpacity
                  onPress={() => {
                    setShowCategoryModal(false);
                    setSelectedImageForCategory(null);
                  }}
                  style={styles.modalCloseButton}
                >
                  <Ionicons name="close" size={24} color="#666" />
                </TouchableOpacity>
              </View>
              <View style={styles.categoriesContainer}>
                {VEHICLE_PHOTO_CATEGORIES.map((category) => (
                  <TouchableOpacity
                    key={category.value}
                    style={styles.categoryCard}
                    onPress={() => setImageCategory(category.value)}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.categoryIconContainer, { backgroundColor: `${category.color}15` }]}>
                      <Ionicons name={category.icon as any} size={32} color={category.color} />
                    </View>
                    <Text style={styles.categoryLabel}>{category.label}</Text>
                    <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        )}

        {/* Modal pour sélectionner le nombre minimum d'années de permis */}
        <Modal
          visible={showLicenseYearsPicker}
          transparent
          animationType="slide"
          onRequestClose={() => setShowLicenseYearsPicker(false)}
        >
          <View style={styles.pickerModalOverlay}>
            <View style={styles.pickerModalContent}>
              <View style={styles.pickerModalHeader}>
                <Text style={styles.pickerModalTitle}>Nombre minimum d'années de permis</Text>
                <TouchableOpacity
                  onPress={() => setShowLicenseYearsPicker(false)}
                  style={styles.pickerModalClose}
                >
                  <Ionicons name="close" size={24} color="#333" />
                </TouchableOpacity>
              </View>
              <FlatList
                data={[
                  { value: '0', label: 'Pas de minimum' },
                  { value: '1', label: '1 an minimum' },
                  { value: '2', label: '2 ans minimum' },
                  { value: '3', label: '3 ans minimum' },
                  { value: '5', label: '5 ans minimum' },
                ]}
                keyExtractor={(item) => item.value}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={[
                      styles.pickerOption,
                      formData.min_license_years === item.value && styles.pickerOptionSelected
                    ]}
                    onPress={() => {
                      handleInputChange('min_license_years', item.value);
                      setShowLicenseYearsPicker(false);
                    }}
                  >
                    <Text style={[
                      styles.pickerOptionText,
                      formData.min_license_years === item.value && styles.pickerOptionTextSelected
                    ]}>
                      {item.label}
                    </Text>
                    {formData.min_license_years === item.value ? (
                      <Ionicons name="checkmark" size={20} color="#2E7D32" />
                    ) : null}
                  </TouchableOpacity>
                )}
              />
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  keyboardView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#2c3e50',
  },
  scrollView: {
    flex: 1,
  },
  scrollContentGuided: {
    paddingBottom: 8,
  },
  guidedProgressCard: {
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  guidedProgressMeta: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2E7D32',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  guidedProgressTitle: {
    marginTop: 6,
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  stepDotsRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 12,
    flexWrap: 'wrap',
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#e2e8f0',
  },
  stepDotActive: {
    backgroundColor: '#2E7D32',
    width: 22,
  },
  stepDotDone: {
    backgroundColor: '#86efac',
  },
  guidedFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    paddingBottom: Platform.OS === 'ios' ? 22 : 14,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  guidedNavBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    flex: 1,
  },
  guidedNavBtnOutline: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
  },
  guidedNavBtnOutlineText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#475569',
  },
  guidedNavBtnPrimary: {
    backgroundColor: '#2E7D32',
  },
  guidedNavBtnPrimaryText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#fff',
  },
  guidedNavBtnDisabled: {
    opacity: 0.45,
  },
  guidedNavBtnTextDisabled: {
    color: '#94a3b8',
  },
  finalStepHint: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 20,
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
  section: {
    backgroundColor: '#fff',
    marginTop: 12,
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 16,
  },
  sectionSubtitle: {
    fontSize: 13,
    color: '#6b7280',
    marginBottom: 12,
  },
  cancellationOption: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#e5e7eb',
    marginBottom: 10,
  },
  cancellationOptionSelected: {
    borderColor: '#2563eb',
    backgroundColor: '#eff6ff',
  },
  cancellationOptionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cancellationOptionLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#374151',
  },
  cancellationOptionLabelSelected: {
    color: '#2563eb',
  },
  cancellationOptionDescription: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 4,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 8,
    marginTop: 12,
  },
  input: {
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  textArea: {
    height: 100,
    textAlignVertical: 'top',
  },
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  optionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  optionButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    backgroundColor: '#fff',
  },
  optionButtonSelected: {
    backgroundColor: '#2E7D32',
    borderColor: '#2E7D32',
  },
  optionText: {
    fontSize: 14,
    color: '#666',
  },
  optionTextSelected: {
    color: '#fff',
    fontWeight: '600',
  },
  locationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    backgroundColor: '#fff',
    gap: 8,
  },
  locationText: {
    flex: 1,
    fontSize: 16,
    color: '#2c3e50',
  },
  addPhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderWidth: 2,
    borderColor: '#2E7D32',
    borderStyle: 'dashed',
    borderRadius: 8,
    gap: 8,
  },
  addPhotoText: {
    fontSize: 16,
    color: '#2E7D32',
    fontWeight: '600',
  },
  addVideoButtonOutline: {
    marginTop: 10,
    borderColor: '#2563eb',
  },
  addVideoButtonText: {
    color: '#2563eb',
  },
  imagesContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 16,
  },
  imageWrapper: {
    position: 'relative',
    width: 100,
    height: 100,
  },
  image: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  removeImageButton: {
    position: 'absolute',
    top: -8,
    right: -8,
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  featuresContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  featureTag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    backgroundColor: '#fff',
    gap: 6,
  },
  featureTagSelected: {
    backgroundColor: '#f0f8f0',
    borderColor: '#2E7D32',
  },
  featureText: {
    fontSize: 14,
    color: '#666',
  },
  featureTextSelected: {
    color: '#2E7D32',
    fontWeight: '600',
  },
  featureTagCustom: {
    backgroundColor: '#f0f8f0',
    borderColor: '#2E7D32',
  },
  customInputRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  customInput: {
    flex: 1,
  },
  addButton: {
    backgroundColor: '#2E7D32',
    padding: 12,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 48,
    minHeight: 48,
  },
  addButtonDisabled: {
    backgroundColor: '#9ca3af',
    opacity: 0.6,
  },
  ruleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    backgroundColor: '#f5f5f5',
    borderRadius: 8,
    marginBottom: 8,
  },
  ruleText: {
    flex: 1,
    fontSize: 14,
    color: '#2c3e50',
  },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2E7D32',
    padding: 16,
    margin: 20,
    borderRadius: 12,
    gap: 8,
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  mainPhotoBadge: {
    position: 'absolute',
    top: 4,
    left: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    gap: 4,
  },
  mainPhotoBadgeText: {
    color: '#FFD700',
    fontSize: 10,
    fontWeight: '600',
  },
  categoryBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  categoryBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '600',
  },
  setMainButton: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: '#2E7D32',
    padding: 6,
    borderRadius: 20,
    opacity: 0.9,
  },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    width: '90%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0f172a',
    flex: 1,
  },
  modalCloseButton: {
    padding: 4,
  },
  categoriesContainer: {
    gap: 12,
  },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    gap: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  categoryIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  categoryLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#0f172a',
    flex: 1,
  },
  modalCancelButton: {
    marginTop: 20,
    padding: 14,
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  modalCancelText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#64748b',
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 16,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    marginBottom: 12,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderColor: '#2E7D32',
    borderRadius: 4,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: '#2E7D32',
  },
  checkboxLabelContainer: {
    flex: 1,
  },
  checkboxLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2c3e50',
    marginBottom: 4,
  },
  checkboxDescription: {
    fontSize: 14,
    color: '#666',
  },
  hourlySection: {
    marginTop: 16,
    padding: 16,
    backgroundColor: '#f0f9ff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  warningContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fef2f2',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
    marginTop: 8,
  },
  warningText: {
    flex: 1,
    marginLeft: 8,
    fontSize: 14,
    color: '#dc2626',
  },
  insuranceDetailsContainer: {
    marginTop: 16,
    paddingLeft: 16,
    borderLeftWidth: 2,
    borderLeftColor: '#2E7D32',
  },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#e2e8f0',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
    gap: 12,
  },
  dateButtonIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#f0fdf4',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateButtonTextContainer: {
    flex: 1,
  },
  dateButtonLabel: {
    fontSize: 12,
    color: '#64748b',
    marginBottom: 2,
    fontWeight: '500',
  },
  dateButtonLabelPlaceholder: {
    color: '#94a3b8',
  },
  dateButtonText: {
    fontSize: 16,
    color: '#0f172a',
    fontWeight: '600',
  },
  dateButtonTextPlaceholder: {
    color: '#94a3b8',
    fontWeight: '400',
  },
  dateModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  dateModalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 20,
    paddingBottom: Platform.OS === 'ios' ? 0 : 20,
    maxHeight: '80%',
  },
  dateModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  dateModalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0f172a',
  },
  dateModalCloseButton: {
    padding: 4,
  },
  datePickerContainer: {
    padding: 20,
    alignItems: 'center',
  },
  datePickerHint: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 16,
    textAlign: 'center',
  },
  selectedDatePreview: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f0fdf4',
    padding: 16,
    borderRadius: 12,
    marginBottom: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    width: '100%',
  },
  selectedDateText: {
    fontSize: 16,
    color: '#166534',
    fontWeight: '600',
    flex: 1,
  },
  datePicker: {
    width: '100%',
  },
  dateModalFooter: {
    flexDirection: 'row',
    padding: 20,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  dateModalCancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateModalCancelText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#64748b',
  },
  dateModalConfirmButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#2E7D32',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateModalConfirmText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  sectionDescription: {
    fontSize: 14,
    color: '#666',
    marginBottom: 16,
    lineHeight: 20,
  },
  licenseSection: {
    marginTop: 16,
    padding: 12,
    backgroundColor: '#f9fafb',
    borderRadius: 8,
  },
  licenseYearsContainer: {
    marginTop: 16,
    paddingLeft: 16,
    borderLeftWidth: 2,
    borderLeftColor: '#2E7D32',
  },
  hintText: {
    fontSize: 12,
    color: '#666',
    marginTop: 8,
    fontStyle: 'italic',
  },
  discountCard: {
    marginTop: 16,
    padding: 16,
    backgroundColor: '#fffbeb',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  longStayDiscountCard: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  discountFieldsContainer: {
    marginTop: 16,
    paddingLeft: 16,
    borderLeftWidth: 2,
    borderLeftColor: '#f59e0b',
  },
  discountFieldRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  discountField: {
    flex: 1,
  },
  tabLikeButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
  },
  tabLikeButtonActive: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#22c55e',
  },
  tabLikeButtonText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#64748b',
  },
  tabLikeButtonTextActive: {
    color: '#166534',
    fontWeight: '600',
  },
  selectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e9ecef',
    marginTop: 8,
  },
  selectButtonText: {
    fontSize: 16,
    color: '#333',
  },
  selectButtonPlaceholder: {
    color: '#999',
  },
  pickerModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  pickerModalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '50%',
  },
  pickerModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  pickerModalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  pickerModalClose: {
    padding: 4,
  },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  pickerOptionSelected: {
    backgroundColor: '#e8f5e9',
  },
  pickerOptionText: {
    fontSize: 16,
    color: '#333',
  },
  pickerOptionTextSelected: {
    color: '#2E7D32',
    fontWeight: '600',
  },
});

export default AddVehicleScreen;

