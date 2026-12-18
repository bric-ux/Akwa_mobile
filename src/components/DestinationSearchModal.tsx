import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Modal,
  FlatList,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  BackHandler,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../services/supabase';
import {
  forwardGeocodeCombined,
  formatForwardGeocodeLabel,
  resolvePreciseLocationFromDevice,
} from '../lib/geolocation';
import { loadRecentSearches, pushRecentSearch } from '../lib/recentSearches';
import { useLanguage } from '../contexts/LanguageContext';
import {
  buildNameIlikeOrFilter,
  haystackMatchesAllTokens,
  normalizeSearchText,
  tokenizeSearchQuery,
} from '../lib/locationTextSearch';

export interface DestinationSuggestion {
  id: string;
  text: string;
  type: 'city' | 'neighborhood' | 'commune' | 'property' | 'recent' | 'popular' | 'map';
  subtitle?: string;
  latitude?: number;
  longitude?: number;
  /** Suggestion OpenStreetMap (hors table locations) */
  fromMap?: boolean;
}

const POPULAR_DESTINATIONS = ['Abidjan', 'Yamoussoukro', 'Grand-Bassam', 'San-Pédro', 'Bouaké'];

type DestinationLabels = {
  recentSearch: string;
  popularDestination: string;
};

function buildDefaultSuggestionsFrom(
  recents: string[],
  filter = '',
  labels: DestinationLabels,
): DestinationSuggestion[] {
  const term = filter.trim().toLowerCase();
  const items: DestinationSuggestion[] = [];

  recents.forEach((search, index) => {
    if (!term || search.toLowerCase().includes(term)) {
      items.push({
        id: `recent_${index}`,
        text: search,
        type: 'recent',
        subtitle: labels.recentSearch,
      });
    }
  });

  POPULAR_DESTINATIONS.forEach((city, index) => {
    if (!term || city.toLowerCase().includes(term)) {
      if (!items.some((i) => i.text === city)) {
        items.push({
          id: `popular_${index}`,
          text: city,
          type: 'popular',
          subtitle: labels.popularDestination,
        });
      }
    }
  });

  return items.slice(0, 10);
}

interface DestinationSearchModalProps {
  visible: boolean;
  initialQuery?: string;
  onClose: () => void;
  onSelect: (suggestion: DestinationSuggestion) => void;
  /** Overlay plein écran dans un Modal parent — évite les Modals imbriqués (Android). */
  embedded?: boolean;
}

const DestinationSearchModal: React.FC<DestinationSearchModalProps> = ({
  visible,
  initialQuery = '',
  onClose,
  onSelect,
  embedded = false,
}) => {
  const { t } = useLanguage();
  const destinationLabels: DestinationLabels = {
    recentSearch: t('search.recentSearch'),
    popularDestination: t('search.popularDestination'),
  };
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DestinationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<TextInput>(null);
  const recentSearchesRef = useRef<string[]>([]);

  useEffect(() => {
    recentSearchesRef.current = recentSearches;
  }, [recentSearches]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await loadRecentSearches();
      if (!cancelled) setRecentSearches(list);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      const list = await loadRecentSearches();
      if (cancelled) return;
      setRecentSearches(list);
      setQuery(initialQuery);
      setResults(buildDefaultSuggestionsFrom(list, initialQuery, destinationLabels));
    })();
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, Platform.OS === 'android' ? 350 : 100);
    return () => {
      cancelled = true;
      clearTimeout(focusTimer);
    };
  }, [visible, initialQuery]);

  useEffect(() => () => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
  }, []);

  // Android : bouton retour ferme la sélection de destination, pas le formulaire parent.
  useEffect(() => {
    if (!visible || !embedded || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, embedded, onClose]);

  const buildDefaultSuggestions = (filter = ''): DestinationSuggestion[] =>
    buildDefaultSuggestionsFrom(recentSearchesRef.current, filter, destinationLabels);

  const searchDestinations = useCallback(async (searchQuery: string) => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setResults(buildDefaultSuggestions(trimmed));
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const suggestions: DestinationSuggestion[] = [];

      recentSearchesRef.current.forEach((search, index) => {
        if (search.toLowerCase().includes(trimmed.toLowerCase())) {
          suggestions.push({
            id: `recent_${index}`,
            text: search,
            type: 'recent',
            subtitle: t('search.recentSearch'),
          });
        }
      });

      const tokens = tokenizeSearchQuery(trimmed);
      const orFilter = buildNameIlikeOrFilter(tokens.length ? tokens : [trimmed]);

      const { data: cities } = await supabase
        .from('locations')
        .select('id, name, type, latitude, longitude')
        .eq('type', 'city')
        .or(orFilter || `name.ilike.%${trimmed}%`)
        .limit(15);

      cities?.forEach((city) => {
        if (tokens.length && !haystackMatchesAllTokens(city.name, tokens)) return;
        suggestions.push({
          id: `city_${city.id}`,
          text: city.name,
          type: 'city',
          subtitle: t('search.city'),
          latitude: city.latitude ?? undefined,
          longitude: city.longitude ?? undefined,
        });
      });

      const { data: communes } = await supabase
        .from('locations')
        .select('id, name, type, parent_id, latitude, longitude')
        .eq('type', 'commune')
        .or(orFilter || `name.ilike.%${trimmed}%`)
        .limit(20);

      if (communes?.length) {
        const parentIds = communes.map((c) => c.parent_id).filter(Boolean) as string[];
        let parentNames: Record<string, string> = {};
        if (parentIds.length > 0) {
          const { data: parents } = await supabase
            .from('locations')
            .select('id, name')
            .in('id', parentIds);
          parents?.forEach((p) => {
            parentNames[p.id] = p.name;
          });
        }
        communes.forEach((commune) => {
          const cityName = commune.parent_id ? parentNames[commune.parent_id] : '';
          const hay = `${commune.name} ${cityName}`;
          if (tokens.length && !haystackMatchesAllTokens(hay, tokens)) return;
          suggestions.push({
            id: `commune_${commune.id}`,
            text: commune.name,
            type: 'commune',
            subtitle: cityName || t('search.commune'),
            latitude: commune.latitude ?? undefined,
            longitude: commune.longitude ?? undefined,
          });
        });
      }

      const { data: neighborhoods } = await supabase
        .from('locations')
        .select('id, name, type, parent_id, latitude, longitude')
        .eq('type', 'neighborhood')
        .or(orFilter || `name.ilike.%${trimmed}%`)
        .limit(25);

      if (neighborhoods?.length) {
        const parentIds = neighborhoods.map((n) => n.parent_id).filter(Boolean) as string[];
        let parentsById: Record<
          string,
          { name: string; parent_id?: string | null; type?: string }
        > = {};
        if (parentIds.length > 0) {
          const { data: parents } = await supabase
            .from('locations')
            .select('id, name, type, parent_id')
            .in('id', parentIds);
          parents?.forEach((p) => {
            parentsById[p.id] = p;
          });
        }
        const gpIds = [
          ...new Set(
            Object.values(parentsById)
              .map((p) => p.parent_id)
              .filter(Boolean) as string[],
          ),
        ];
        let cityNames: Record<string, string> = {};
        if (gpIds.length) {
          const { data: citiesRows } = await supabase
            .from('locations')
            .select('id, name')
            .in('id', gpIds);
          citiesRows?.forEach((c) => {
            cityNames[c.id] = c.name;
          });
        }
        neighborhoods.forEach((neighborhood) => {
          const parent = neighborhood.parent_id
            ? parentsById[neighborhood.parent_id]
            : null;
          const communeName = parent?.name || '';
          const cityName = parent?.parent_id ? cityNames[parent.parent_id] || '' : '';
          const hay = `${neighborhood.name} ${communeName} ${cityName}`;
          if (tokens.length && !haystackMatchesAllTokens(hay, tokens)) return;
          suggestions.push({
            id: `neighborhood_${neighborhood.id}`,
            text: neighborhood.name,
            type: 'neighborhood',
            subtitle: communeName
              ? t('search.neighborhoodWithCommune', { commune: communeName })
              : t('search.neighborhood'),
            latitude: neighborhood.latitude ?? undefined,
            longitude: neighborhood.longitude ?? undefined,
          });
        });
      }

      // Secours OpenStreetMap : multi-mots ou peu de résultats DB
      const dbPlaceCount = suggestions.filter(
        (s) =>
          s.type === 'city' || s.type === 'commune' || s.type === 'neighborhood',
      ).length;
      if (tokens.length > 1 || dbPlaceCount < 5) {
        const osmHits = await forwardGeocodeCombined(trimmed, { limit: 8 });
        for (const hit of osmHits) {
          const label = formatForwardGeocodeLabel(hit);
          const already = suggestions.some(
            (s) =>
              normalizeSearchText(s.text) === normalizeSearchText(hit.shortName) ||
              normalizeSearchText(s.text) === normalizeSearchText(label),
          );
          if (already) continue;
          const areaHint = label
            .split(',')
            .slice(1, 3)
            .map((p) => p.trim())
            .filter(Boolean)
            .join(' · ');
          suggestions.push({
            id: `osm_${hit.placeId}`,
            text: label,
            type: hit.typeHint === 'neighborhood' ? 'neighborhood' : hit.typeHint,
            subtitle: areaHint
              ? t('search.onMapWithArea', { area: areaHint })
              : t('search.onMap'),
            latitude: hit.latitude,
            longitude: hit.longitude,
            fromMap: true,
          });
        }
      }

      setResults(suggestions.slice(0, 14));
    } catch (error) {
      console.error('Erreur recherche destination:', error);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [t]);

  const handleQueryChange = (text: string) => {
    setQuery(text);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    if (text.trim().length < 2) {
      setResults(buildDefaultSuggestions(text));
      setLoading(false);
      return;
    }
    setLoading(true);
    searchTimeoutRef.current = setTimeout(() => {
      searchDestinations(text);
    }, 300);
  };

  const handleSelect = (item: DestinationSuggestion) => {
    Keyboard.dismiss();
    void pushRecentSearch(item.text).then(setRecentSearches);
    onSelect(item);
    onClose();
  };

  const handleGeolocate = async () => {
    try {
      setGeoLoading(true);
      Keyboard.dismiss();
      const result = await resolvePreciseLocationFromDevice();
      const matched = result.matchedLocation;
      const label = result.addressLabel || matched?.name;
      if (!label?.trim()) {
        Alert.alert(t('search.location'), t('search.nearMeFailed'));
        return;
      }
      const type =
        matched?.type === 'neighborhood' ||
        matched?.type === 'commune' ||
        matched?.type === 'city'
          ? matched.type
          : 'city';
      handleSelect({
        id: matched?.id ? `geo_${matched.id}` : `geo_${result.coords.latitude}_${result.coords.longitude}`,
        text: label.trim(),
        type,
        subtitle: t('search.nearMe'),
        latitude: result.coords.latitude,
        longitude: result.coords.longitude,
      });
    } catch (e) {
      Alert.alert(
        t('search.location'),
        e instanceof Error
          ? e.message
          : t('search.gpsPermission'),
      );
    } finally {
      setGeoLoading(false);
    }
  };

  const iconForType = (type: DestinationSuggestion['type']) => {
    switch (type) {
      case 'recent': return 'time-outline';
      case 'popular': return 'star-outline';
      case 'commune': return 'business-outline';
      case 'neighborhood': return 'home-outline';
      case 'property': return 'home-outline';
      case 'map': return 'map-outline';
      default: return 'location-outline';
    }
  };

  const colorForType = (type: DestinationSuggestion['type']) => {
    switch (type) {
      case 'recent': return '#6b7280';
      case 'popular': return '#e67e22';
      case 'commune': return '#8b5cf6';
      case 'neighborhood': return '#10b981';
      case 'map': return '#0ea5e9';
      default: return '#2563eb';
    }
  };

  const renderItem = ({ item }: { item: DestinationSuggestion }) => (
    <TouchableOpacity
      style={styles.resultItem}
      onPress={() => handleSelect(item)}
      activeOpacity={0.7}
    >
      <Ionicons
        name={item.fromMap ? 'map-outline' : iconForType(item.type)}
        size={22}
        color={item.fromMap ? '#0ea5e9' : colorForType(item.type)}
      />
      <View style={styles.resultText}>
        <Text style={styles.resultName}>{item.text}</Text>
        {item.subtitle ? <Text style={styles.resultSubtitle}>{item.subtitle}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color="#d1d5db" />
    </TouchableOpacity>
  );

  const showEmpty = !loading && query.trim().length >= 2 && results.length === 0;

  const content = (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        enabled={Platform.OS === 'ios'}
      >
          <View style={styles.header}>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel={t('common.close')}>
              <Ionicons name="close" size={24} color="#1f2937" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>{t('search.chooseDestination')}</Text>
            <View style={styles.closeBtn} />
          </View>

          <View style={styles.searchBar}>
            <Ionicons name="search" size={20} color="#6b7280" />
            <TextInput
              ref={inputRef}
              style={styles.searchInput}
              placeholder={t('search.cityPlaceholder')}
              placeholderTextColor="#9ca3af"
              value={query}
              onChangeText={handleQueryChange}
              autoFocus={!embedded}
              showSoftInputOnFocus
              autoCorrect={false}
              autoCapitalize="words"
              returnKeyType="search"
              blurOnSubmit={false}
            />
            {query.length > 0 && (
              <TouchableOpacity onPress={() => handleQueryChange('')}>
                <Ionicons name="close-circle" size={20} color="#9ca3af" />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={styles.geoBtn}
            onPress={handleGeolocate}
            disabled={geoLoading || loading}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={t('search.nearMe')}
          >
            {geoLoading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="navigate" size={18} color="#fff" />
                <Text style={styles.geoBtnText}>{t('search.nearMe')}</Text>
              </>
            )}
          </TouchableOpacity>

          {loading && (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color="#2E7D32" />
              <Text style={styles.loadingText}>{t('search.searching')}</Text>
            </View>
          )}

          {!loading && query.trim().length < 2 && results.length > 0 && (
            <Text style={styles.sectionLabel}>{t('search.suggestions')}</Text>
          )}

          <FlatList
            style={styles.list}
            data={results}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            keyboardShouldPersistTaps="always"
            keyboardDismissMode={Platform.OS === 'android' ? 'on-drag' : 'none'}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              showEmpty ? (
                <View style={styles.emptyState}>
                  <Ionicons name="search-outline" size={48} color="#d1d5db" />
                  <Text style={styles.emptyText}>{t('search.noResultsFor', { query })}</Text>
                </View>
              ) : null
            }
          />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );

  if (!visible) return null;

  if (embedded) {
    return <View style={styles.embeddedOverlay}>{content}</View>;
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      onRequestClose={onClose}
    >
      {content}
    </Modal>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#fff',
  },
  flex: {
    flex: 1,
  },
  embeddedOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 1000,
    elevation: 24,
    backgroundColor: '#fff',
  },
  list: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#1f2937',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#f3f4f6',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  geoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 12,
    backgroundColor: '#2563eb',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  geoBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#1f2937',
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
    paddingHorizontal: 4,
    minHeight: 44,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  loadingText: {
    fontSize: 14,
    color: '#6b7280',
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6b7280',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  listContent: {
    paddingHorizontal: 8,
    paddingBottom: 24,
  },
  resultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  resultText: {
    flex: 1,
  },
  resultName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
  },
  resultSubtitle: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 2,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyText: {
    fontSize: 15,
    color: '#6b7280',
    marginTop: 12,
    textAlign: 'center',
  },
});

export default DestinationSearchModal;
