import React, { useState, useEffect } from 'react';
import { useSaveSheet } from './trips/SaveSheet';
import { useFeatureFlags } from '../contexts/FeatureFlagsContext';
import { View, StyleSheet, Alert, Dimensions } from 'react-native';
import { Vehicle } from '../types';
import { useCurrency } from '../hooks/useCurrency';
import { useVehicleFavorites } from '../hooks/useVehicleFavorites';
import { useAuthRedirect } from '../hooks/useAuthRedirect';
import CardImageStrip from './CardImageStrip';
import ExploreShelfPhotoCard from './ExploreShelfPhotoCard';
import { getVehicleCoverUrl, getVehicleGalleryUrls } from '../utils/media';
import { formatCardLocationLabel } from '../utils/locationLabel';
import {
  formatExploreShelfHeadline,
  formatExploreShelfRatingSubtitle,
} from '../constants/exploreShelfCard';

/** Marge liste VehiclesScreen (paddingHorizontal 16). */
const LIST_PAD = 16;
/** Ratio 4:3 un peu plus compact que plein écran — largeur utile = écran − paddings liste. */
const IMAGE_HEIGHT = Math.round(
  (Dimensions.get('window').width - LIST_PAD * 2) * (3 / 5),
);

interface VehicleCardProps {
  vehicle: Vehicle;
  onPress: (vehicle: Vehicle) => void;
  variant?: 'grid' | 'list';
  /** Même carte que les résultats, en plus petit (fiches : « Ces véhicules pourraient vous intéresser »). */
  compact?: boolean;
}

/** Carte réduite : largeur fixe, image au même ratio que la liste. */
const COMPACT_WIDTH = 240;
const COMPACT_IMAGE_HEIGHT = Math.round(COMPACT_WIDTH * (3 / 5));

const VehicleCard: React.FC<VehicleCardProps> = ({
  vehicle,
  onPress,
  variant = 'list',
  compact = false,
}) => {
  const { formatPrice } = useCurrency();
  const { requireAuthForFavorites } = useAuthRedirect();
  const {
    toggleFavorite,
    isFavoriteSync,
    loading: favoriteLoading,
    cacheVersion,
    refreshCache,
  } = useVehicleFavorites();
  const [isFavorited, setIsFavorited] = useState(() => isFavoriteSync(vehicle.id));

  useEffect(() => {
    setIsFavorited(isFavoriteSync(vehicle.id));
  }, [vehicle.id, cacheVersion, isFavoriteSync]);

  const saveSheet = useSaveSheet();
  const { flags: featureFlags } = useFeatureFlags();
  const handleFavoritePress = async (e: { stopPropagation: () => void }) => {
    e.stopPropagation();

    // Même comportement que la fiche : « Enregistrer » (Mes favoris ou un voyage de groupe).
    if (saveSheet && featureFlags.group_payment) {
      const title = [vehicle.brand, vehicle.model, vehicle.year].filter(Boolean).join(' ').trim() || vehicle.title || 'Voiture';
      requireAuthForFavorites(() => saveSheet.openSave({ kind: 'vehicle', id: vehicle.id, title }));
      return;
    }

    requireAuthForFavorites(async () => {
      try {
        const newFavoriteState = await toggleFavorite(vehicle.id);
        setIsFavorited(newFavoriteState);
        await refreshCache();
      } catch (error: any) {
        Alert.alert('Erreur', error.message || 'Impossible de modifier les favoris');
      }
    });
  };

  const vehicleImages = getVehicleGalleryUrls(vehicle);
  const coverUri =
    getVehicleCoverUrl(vehicle) || vehicleImages[0] || 'https://via.placeholder.com/300x200';

  const vehicleTitle =
    [vehicle.brand, vehicle.model, vehicle.year].filter(Boolean).join(' ').trim() ||
    vehicle.title ||
    'Véhicule';

  const locationLabel = (() => {
    if (vehicle.location) {
      return formatCardLocationLabel(vehicle.location as any) || undefined;
    }
    const locationName = (vehicle as any).location_name as string | undefined;
    if (locationName?.trim()) {
      return formatCardLocationLabel(locationName) || undefined;
    }
    return undefined;
  })();

  return (
    <View style={[styles.outer, variant === 'list' && styles.listOuter, compact && styles.compactOuter]}>
      <ExploreShelfPhotoCard
        onPress={() => onPress(vehicle)}
        imageHandlesPress
        imageAspect="list"
        imageHeight={compact ? COMPACT_IMAGE_HEIGHT : IMAGE_HEIGHT}
        title={formatExploreShelfHeadline({
          title: vehicleTitle,
          typeLabel: 'Véhicule',
        })}
        location={locationLabel}
        subtitle={formatExploreShelfRatingSubtitle(vehicle.rating, vehicle.review_count)}
        priceLabel={`${formatPrice(vehicle.price_per_day || 0)}/jour`}
        onFavoritePress={handleFavoritePress}
        isFavorited={isFavorited}
        favoriteLoading={favoriteLoading}
        image={
          <CardImageStrip
            urls={vehicleImages.length > 0 ? vehicleImages : [coverUri]}
            height={compact ? COMPACT_IMAGE_HEIGHT : IMAGE_HEIGHT}
            onPress={() => onPress(vehicle)}
            recyclingKey={`${vehicle.id}-list`}
          />
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  outer: {
    alignSelf: 'stretch',
  },
  listOuter: {
    marginBottom: 14,
  },
  compactOuter: {
    width: COMPACT_WIDTH,
    marginBottom: 0,
    alignSelf: 'auto',
  },
});

export default VehicleCard;
