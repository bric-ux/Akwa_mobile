import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useNavigation } from '@react-navigation/native';
import MediaThumb from '../components/MediaThumb';
import AppVideo from '../components/AppVideo';
import { useOnboardingStaff } from '../hooks/useOnboardingStaff';
import {
  fetchMediaListings,
  saveMediaToGallery,
  type MediaItem,
  type MediaListing,
  type MediaListingKind,
} from '../services/adminMediaLibrary';

const TABS: { kind: MediaListingKind; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { kind: 'residence', label: 'Résidences', icon: 'home-outline' },
  { kind: 'vehicle', label: 'Véhicules', icon: 'car-outline' },
  { kind: 'hotel', label: 'Hôtels', icon: 'business-outline' },
  { kind: 'monthly', label: 'Bail longue durée', icon: 'key-outline' },
];

const ACCENT = '#e67e22';
const GRID_GAP = 4;
const COLUMNS = 3;

const countLabel = (media: MediaItem[]) => {
  const videos = media.filter((m) => m.isVideo).length;
  const photos = media.length - videos;
  const parts = [];
  if (photos) parts.push(`${photos} photo${photos > 1 ? 's' : ''}`);
  if (videos) parts.push(`${videos} vidéo${videos > 1 ? 's' : ''}`);
  return parts.join(' · ');
};

/**
 * Admin et sous-admins : photos et vidéos des annonces publiées, à enregistrer
 * dans la galerie du téléphone pour créer du contenu (réseaux sociaux).
 */
const AdminMediaLibraryScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { isStaff, loading: staffLoading } = useOnboardingStaff();
  const { width } = useWindowDimensions();

  const [kind, setKind] = useState<MediaListingKind>('residence');
  const [listings, setListings] = useState<MediaListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<MediaListing | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const [reloadKey, setReloadKey] = useState(0);

  // Chargement de l'onglet ; résultat ignoré si l'on a changé d'onglet entre-temps.
  // `loading` est remis à vrai par l'action qui déclenche le chargement (onglet, réessayer).
  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    fetchMediaListings(kind)
      .then((data) => {
        if (cancelled) return;
        setListings(data);
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        console.error('[Médiathèque] chargement', e);
        setListings([]);
        setError('Impossible de charger les annonces. Vérifiez la connexion et réessayez.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isStaff, kind, reloadKey]);

  // Retour Android : ferme d'abord l'annonce ouverte.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (progress) return true;
      if (open) {
        setOpen(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [open, progress]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return listings;
    return listings.filter((l) => `${l.title} ${l.subtitle ?? ''}`.toLowerCase().includes(q));
  }, [listings, query]);

  const openListing = (l: MediaListing) => {
    setSelected(new Set());
    setViewerIndex(null);
    setOpen(l);
  };

  const toggle = (url: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });

  const save = async (items: MediaItem[]) => {
    if (!items.length || progress) return;
    setProgress({ done: 0, total: items.length });
    try {
      const res = await saveMediaToGallery(items, (done, total) => setProgress({ done, total }));
      if (res.denied) {
        Alert.alert(
          'Accès à la galerie refusé',
          'Autorisez AkwaHome à enregistrer des photos dans les réglages du téléphone, puis réessayez.',
        );
        return;
      }
      setSelected(new Set());
      Alert.alert(
        res.failed ? 'Enregistrement partiel' : 'Enregistré dans la galerie',
        res.failed
          ? `${res.saved} fichier(s) enregistré(s), ${res.failed} en échec (connexion ?). Réessayez pour ceux qui manquent.`
          : `${res.saved} fichier${res.saved > 1 ? 's' : ''} enregistré${res.saved > 1 ? 's' : ''} dans votre galerie.`,
      );
    } catch (e) {
      console.error('[Médiathèque] enregistrement', e);
      Alert.alert('Erreur', "L'enregistrement a échoué. Réessayez.");
    } finally {
      setProgress(null);
    }
  };

  if (!isStaff) {
    return (
      <SafeAreaView style={styles.center} edges={['top']}>
        {staffLoading ? (
          <ActivityIndicator color={ACCENT} />
        ) : (
          <>
            <Ionicons name="shield-outline" size={56} color="#ccc" />
            <Text style={styles.deniedTitle}>Accès réservé</Text>
            <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginTop: 16 }}>
              <Text style={styles.deniedLink}>Retour</Text>
            </TouchableOpacity>
          </>
        )}
      </SafeAreaView>
    );
  }

  const tile = (width - 24 - GRID_GAP * (COLUMNS - 1)) / COLUMNS;

  // ----- Annonce ouverte : grille des médias -----
  if (open) {
    const allSelected = selected.size === open.media.length;
    const chosen = open.media.filter((m) => selected.has(m.url));
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => !progress && setOpen(null)} style={styles.back} accessibilityLabel="Retour à la liste">
            <Ionicons name="arrow-back" size={24} color="#333" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {open.title}
            </Text>
            <Text style={styles.headerSub}>{countLabel(open.media)}</Text>
          </View>
          <View style={styles.back} />
        </View>

        <View style={styles.toolbar}>
          <Text style={styles.toolbarText}>
            {selected.size ? `${selected.size} sélectionné${selected.size > 1 ? 's' : ''}` : 'Touchez pour voir · pastille pour sélectionner'}
          </Text>
          <TouchableOpacity
            onPress={() => setSelected(allSelected ? new Set() : new Set(open.media.map((m) => m.url)))}
            disabled={!!progress}
          >
            <Text style={styles.toolbarAction}>{allSelected ? 'Tout désélectionner' : 'Tout sélectionner'}</Text>
          </TouchableOpacity>
        </View>

        <FlatList
          data={open.media}
          keyExtractor={(m) => m.url}
          numColumns={COLUMNS}
          contentContainerStyle={{ padding: 12, paddingBottom: 110 }}
          columnWrapperStyle={{ gap: GRID_GAP }}
          ItemSeparatorComponent={() => <View style={{ height: GRID_GAP }} />}
          renderItem={({ item, index }) => {
            const isSel = selected.has(item.url);
            return (
              <Pressable
                onPress={() => setViewerIndex(index)}
                onLongPress={() => !progress && toggle(item.url)}
                style={{ width: tile, height: tile }}
                accessibilityLabel={`Voir ${item.isVideo ? 'la vidéo' : 'la photo'} ${index + 1}`}
              >
                {item.isVideo ? (
                  <View style={[styles.videoTile, { width: tile, height: tile }]}>
                    <Ionicons name="videocam" size={28} color="#fff" />
                    <Text style={styles.videoText}>Vidéo</Text>
                  </View>
                ) : (
                  <MediaThumb
                    uri={item.url}
                    isVideo={false}
                    style={{ width: tile, height: tile, borderRadius: 6 }}
                    priority="low"
                    recyclingKey={item.url}
                  />
                )}
                {isSel ? <View style={styles.selOverlay} /> : null}
                <Pressable
                  onPress={() => !progress && toggle(item.url)}
                  hitSlop={10}
                  style={[styles.check, isSel && styles.checkOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isSel }}
                  accessibilityLabel={`Sélectionner ${item.isVideo ? 'la vidéo' : 'la photo'} ${index + 1}`}
                >
                  {isSel ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
                </Pressable>
              </Pressable>
            );
          }}
        />

        <View style={styles.bottomBar}>
          {progress ? (
            <View style={styles.progressRow}>
              <ActivityIndicator color={ACCENT} />
              <Text style={styles.progressText}>
                Enregistrement {progress.done}/{progress.total}…
              </Text>
            </View>
          ) : (
            <>
              <TouchableOpacity
                style={[styles.primaryBtn, !chosen.length && styles.btnDisabled]}
                disabled={!chosen.length}
                onPress={() => save(chosen)}
              >
                <Ionicons name="download-outline" size={18} color="#fff" />
                <Text style={styles.primaryText}>
                  Enregistrer{chosen.length ? ` (${chosen.length})` : ''}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => save(open.media)}>
                <Text style={styles.secondaryText}>Tout ({open.media.length})</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        <Modal
          visible={viewerIndex !== null}
          animationType="fade"
          onRequestClose={() => setViewerIndex(null)}
          supportedOrientations={['portrait', 'landscape']}
        >
          {viewerIndex !== null ? (
            <View style={styles.viewerBg}>
              <FlatList
                data={open.media}
                keyExtractor={(m) => m.url}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                initialScrollIndex={viewerIndex}
                getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
                onMomentumScrollEnd={(e) => setViewerIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
                renderItem={({ item, index }) => (
                  <View style={{ width, flex: 1, justifyContent: 'center' }}>
                    {item.isVideo ? (
                      index === viewerIndex ? (
                        <AppVideo source={{ uri: item.url }} style={styles.viewerMedia} nativeControls shouldPlay />
                      ) : (
                        <View style={[styles.viewerMedia, styles.videoTile]}>
                          <Ionicons name="videocam" size={40} color="#fff" />
                        </View>
                      )
                    ) : (
                      <Image source={item.url} style={styles.viewerMedia} contentFit="contain" transition={150} />
                    )}
                  </View>
                )}
              />

              <SafeAreaView edges={['top']} style={styles.viewerTop}>
                <TouchableOpacity onPress={() => setViewerIndex(null)} style={styles.viewerIconBtn} accessibilityLabel="Fermer">
                  <Ionicons name="close" size={28} color="#fff" />
                </TouchableOpacity>
                <Text style={styles.viewerCounter}>
                  {viewerIndex + 1} / {open.media.length}
                </Text>
                <View style={styles.viewerIconBtn} />
              </SafeAreaView>

              {(() => {
                const current = open.media[viewerIndex];
                if (!current) return null;
                const isSel = selected.has(current.url);
                return (
                  <SafeAreaView edges={['bottom']} style={styles.viewerBottom}>
                    <TouchableOpacity
                      style={[styles.viewerSelectBtn, isSel && styles.viewerSelectBtnOn]}
                      onPress={() => !progress && toggle(current.url)}
                      disabled={!!progress}
                    >
                      <Ionicons name={isSel ? 'checkmark-circle' : 'ellipse-outline'} size={20} color="#fff" />
                      <Text style={styles.viewerBtnText}>{isSel ? 'Sélectionnée' : 'Sélectionner'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.viewerSaveBtn}
                      onPress={() => save([current])}
                      disabled={!!progress}
                    >
                      {progress ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="download-outline" size={20} color="#fff" />
                          <Text style={styles.viewerBtnText}>Enregistrer</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </SafeAreaView>
                );
              })()}
            </View>
          ) : null}
        </Modal>
      </SafeAreaView>
    );
  }

  // ----- Liste des annonces -----
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.back} accessibilityLabel="Retour">
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { flex: 1 }]}>Médiathèque</Text>
        <View style={styles.back} />
      </View>

      <View style={styles.tabs}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.kind}
            style={[styles.tab, kind === t.kind && styles.tabOn]}
            onPress={() => {
              if (t.kind === kind) return;
              setQuery('');
              setLoading(true);
              setKind(t.kind);
            }}
          >
            <Ionicons name={t.icon} size={15} color={kind === t.kind ? '#fff' : '#475569'} />
            <Text style={[styles.tabText, kind === t.kind && styles.tabTextOn]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.searchWrap}>
        <Ionicons name="search" size={16} color="#94a3b8" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Rechercher une annonce ou un quartier"
          placeholderTextColor="#94a3b8"
          style={styles.search}
        />
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 32 }} color={ACCENT} />
      ) : error ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            onPress={() => {
              setLoading(true);
              setReloadKey((n) => n + 1);
            }}
            style={{ marginTop: 12 }}
          >
            <Text style={styles.deniedLink}>Réessayer</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(l) => l.id}
          contentContainerStyle={{ padding: 12, gap: 10 }}
          ListHeaderComponent={
            <Text style={styles.intro}>
              Photos et vidéos des annonces publiées, à enregistrer dans la galerie du téléphone pour les réseaux sociaux.
            </Text>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{query ? 'Aucune annonce trouvée.' : 'Aucune annonce publiée avec des photos dans cette catégorie pour le moment.'}</Text>
            </View>
          }
          renderItem={({ item }) => {
            const cover = item.media.find((m) => !m.isVideo);
            return (
              <TouchableOpacity style={styles.row} onPress={() => openListing(item)} activeOpacity={0.8}>
                {cover ? (
                  <MediaThumb uri={cover.url} isVideo={false} style={styles.rowThumb} priority="low" recyclingKey={item.id} />
                ) : (
                  <View style={[styles.rowThumb, styles.videoTile]}>
                    <Ionicons name="videocam" size={22} color="#fff" />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  {item.subtitle ? (
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                  <Text style={styles.rowCount}>{countLabel(item.media)}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#fff' },
  deniedTitle: { marginTop: 12, fontSize: 18, fontWeight: '600' },
  deniedLink: { color: '#e74c3c', fontWeight: '600' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  back: { width: 40, alignItems: 'center' },
  headerTitle: { textAlign: 'center', fontSize: 16, fontWeight: '700', color: '#222' },
  headerSub: { textAlign: 'center', fontSize: 12, color: '#64748b', marginTop: 1 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 12 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  tabOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  tabText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  tabTextOn: { color: '#fff' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 12,
    marginTop: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  search: { flex: 1, paddingVertical: 10, fontSize: 14, color: '#0f172a' },
  intro: { fontSize: 13, color: '#64748b', marginBottom: 2 },
  empty: { alignItems: 'center', padding: 32 },
  emptyText: { color: '#64748b', textAlign: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#fff',
  },
  rowThumb: { width: 72, height: 72, borderRadius: 8, overflow: 'hidden' },
  rowTitle: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  rowSub: { fontSize: 13, color: '#64748b', marginTop: 2 },
  rowCount: { fontSize: 12, color: ACCENT, fontWeight: '600', marginTop: 4 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  toolbarText: { flex: 1, fontSize: 13, color: '#64748b' },
  toolbarAction: { fontSize: 13, fontWeight: '700', color: ACCENT },
  videoTile: { backgroundColor: '#1e293b', borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  videoText: { color: '#fff', fontSize: 11, marginTop: 4, fontWeight: '600' },
  selOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 6, backgroundColor: 'rgba(230,126,34,0.28)', borderWidth: 3, borderColor: ACCENT },
  check: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: ACCENT, borderColor: ACCENT },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    paddingBottom: 24,
    backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: ACCENT,
  },
  btnDisabled: { opacity: 0.45 },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ACCENT,
  },
  secondaryText: { color: ACCENT, fontWeight: '700', fontSize: 14 },
  progressRow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 13 },
  progressText: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  viewerBg: { flex: 1, backgroundColor: '#000' },
  viewerMedia: { width: '100%', height: '100%' },
  viewerTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingBottom: 6,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  viewerIconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  viewerCounter: { color: '#fff', fontSize: 15, fontWeight: '600' },
  viewerBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  viewerSelectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    marginBottom: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.7)',
  },
  viewerSelectBtnOn: { backgroundColor: 'rgba(230,126,34,0.35)', borderColor: ACCENT },
  viewerSaveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    marginBottom: 12,
    borderRadius: 10,
    backgroundColor: ACCENT,
  },
  viewerBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});

export default AdminMediaLibraryScreen;
