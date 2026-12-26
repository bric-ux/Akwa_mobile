import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useAvailabilityCalendar } from '../hooks/useAvailabilityCalendar';
import {
  blockedNightsCount,
  departureAfterBlock,
  lastBlockedNight,
  parseDayStr,
  toDayStr,
} from '../utils/blockedNights';
import { useBlockedDates, BlockedDate } from '../hooks/useBlockedDates';
import { useICalSync, ICalLink } from '../hooks/useICalSync';
import { supabase } from '../services/supabase';
import { useAuth } from '../services/AuthContext';
import { ListingSwitcher, NightsCalendarBody, NightsSaveBar, useNightsCalendar } from '../components/host/NightsCalendar';
import * as Clipboard from 'expo-clipboard';

const ICAL_PLATFORMS = [
  { value: 'airbnb', label: 'Airbnb' },
  { value: 'booking', label: 'Booking.com' },
  { value: 'vrbo', label: 'Vrbo' },
  { value: 'other', label: 'Autre site' },
];
const platformLabel = (value: string) => ICAL_PLATFORMS.find((p) => p.value === value)?.label || value;

const PropertyCalendarScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute();
  const { propertyId } = route.params as { propertyId: string };

  const { unavailableDates, loading: calendarLoading, refetch, isDateUnavailable } = useAvailabilityCalendar(propertyId);
  const { getBlockedDates, blockDates, unblockDates, loading: blockedLoading } = useBlockedDates();
  const { getICalLinks, addICalLink, syncCalendar, removeICalLink, clearSyncedBlockedDates, loading: icalLoading } = useICalSync();

  const [blockedDatesList, setBlockedDatesList] = useState<BlockedDate[]>([]);
  const { user } = useAuth();
  const [currentMonth, setCurrentMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [icalLinks, setICalLinks] = useState<ICalLink[]>([]);
  const [showICalForm, setShowICalForm] = useState(false);
  const [icalUrl, setICalUrl] = useState('');
  const [icalPlatform, setICalPlatform] = useState('airbnb');
  const [exportUrl, setExportUrl] = useState<string>('');
  const freePlatforms = ICAL_PLATFORMS.filter((p) => !icalLinks.some((l) => l.platform === p.value));

  useEffect(() => {
    if (!freePlatforms.some((p) => p.value === icalPlatform)) setICalPlatform(freePlatforms[0]?.value || '');
  }, [icalLinks]);

  useEffect(() => {
    loadBlockedDates();
    loadICalLinks();
    generateExportUrl();
  }, [propertyId]);

  const generateExportUrl = async () => {
    // Générer l'URL d'export iCal pour cette propriété
    // IMPORTANT: L'URL doit pointer vers un vrai flux .ics (text/calendar) pour fonctionner sur Airbnb/Booking/etc.
    // On utilise l'Edge Function Supabase qui sert un fichier ICS.
    const supabaseUrl = supabase?.supabaseUrl || 'https://hqzgndjbxzgsyfoictgo.supabase.co';
    setExportUrl(`${supabaseUrl}/functions/v1/export-ical/${propertyId}.ics`);
  };

  const handleCopyExportUrl = async () => {
    try {
      await Clipboard.setStringAsync(exportUrl);
      Alert.alert('Succès', 'Lien d\'export copié dans le presse-papiers');
    } catch (error) {
      Alert.alert('Erreur', 'Impossible de copier le lien');
    }
  };

  const loadBlockedDates = async () => {
    const dates = await getBlockedDates(propertyId);
    setBlockedDatesList(dates);
  };

  const loadICalLinks = async () => {
    const links = await getICalLinks(propertyId);
    setICalLinks(links);
  };

  const handleAddICalLink = async () => {
    if (!icalUrl.trim()) {
      Alert.alert('Erreur', 'Veuillez entrer une URL iCal');
      return;
    }
    
    const platform = icalPlatform;
    const result = await addICalLink(propertyId, platform, icalUrl);
    if (result.success) {
      setICalUrl('');
      setShowICalForm(false);
      await loadICalLinks();
      // Première importation tout de suite, sans attendre la mise à jour automatique.
      await handleSyncCalendar(platform);
    }
  };

  const handleSyncCalendar = async (platform: string) => {
    const result = await syncCalendar(propertyId, platform);
    if (result.success) {
      await refetch();
      await loadBlockedDates();
      await loadICalLinks();
    }
  };

  const handleRemoveICalLink = async (linkId: string, platform: string) => {
    Alert.alert(
      `Retirer ${platformLabel(platform)} ?`,
      'Les dates importées depuis ce site seront libérées.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Retirer',
          style: 'destructive',
          onPress: async () => {
            await clearSyncedBlockedDates(propertyId, platform, true);
            const result = await removeICalLink(linkId);
            if (result.success) {
              await loadICalLinks();
              await loadBlockedDates();
              await refetch();
            }
          },
        },
      ]
    );
  };

  // Les périodes terminées n'intéressent plus l'hôte : on n'affiche que celles à venir.
  const todayStr = toDayStr(new Date());
  const upcomingPeriods = unavailableDates
    .filter((period) => period.end_date >= todayStr)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      loadBlockedDates(),
      loadICalLinks(),
      refetch(),
    ]);
    setRefreshing(false);
  };

  const cal = useNightsCalendar({
    propertyId,
    blockedRows: blockedDatesList,
    isNightTaken: isDateUnavailable,
    userId: user?.id,
    onSaved: async () => {
      setSavedAt(Date.now());
      await loadBlockedDates();
      await refetch();
    },
  });

  const handleUnblock = async (id: string) => {
    Alert.alert(
      'Débloquer les dates',
      'Êtes-vous sûr de vouloir débloquer ces dates ?',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Débloquer',
          style: 'destructive',
          onPress: async () => {
            const result = await unblockDates(id);
            if (result.success) {
              loadBlockedDates();
              refetch();
            }
          },
        },
      ]
    );
  };

  const formatDateShort = (date: Date) => {
    return date.toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Calendrier</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
      >
        <ListingSwitcher
          propertyId={propertyId}
          userId={user?.id}
          onSwitch={(id) => (navigation as any).replace('PropertyCalendar', { propertyId: id })}
        />
        <View style={styles.calendarSection}>
          <NightsCalendarBody cal={cal} month={currentMonth} setMonth={setCurrentMonth} />
        </View>

        {/* Périodes indisponibles */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Périodes indisponibles à venir</Text>
          {calendarLoading ? (
            <ActivityIndicator size="small" color="#e67e22" />
          ) : upcomingPeriods.length === 0 ? (
            <Text style={styles.emptyText}>Aucune période indisponible</Text>
          ) : (
            upcomingPeriods.map((period, index) => {
              const isBlocked = blockedDatesList.find(
                b => b.start_date === period.start_date && b.end_date === period.end_date
              );

              return (
                <View key={index} style={styles.periodCard}>
                  <View style={styles.periodInfo}>
                    <View style={[
                      styles.badge,
                      (period.reason || '').startsWith('Synchronisation')
                        ? styles.badgeSynced
                        : period.reason === 'Réservé'
                          ? styles.badgeReserved
                          : styles.badgeBlocked
                    ]}>
                      <Text style={styles.badgeText}>
                        {period.reason || 'Bloqué'}
                      </Text>
                    </View>
                    <Text style={styles.periodDate}>
                      {period.endExclusive === false
                        ? (() => {
                            // Nuits bloquées : on affiche arrivée → départ, comme une réservation.
                            const nights = blockedNightsCount(period.start_date, period.end_date);
                            return `${formatDateShort(parseDayStr(period.start_date))} → ${formatDateShort(parseDayStr(departureAfterBlock(period.end_date)))} · ${nights} nuit${nights > 1 ? 's' : ''}`;
                          })()
                        : `${formatDateShort(parseDayStr(period.start_date))} → ${formatDateShort(parseDayStr(period.end_date))}`}
                    </Text>
                  </View>
                  {isBlocked && (
                    <TouchableOpacity
                      onPress={() => handleUnblock(isBlocked.id)}
                      disabled={blockedLoading}
                    >
                      <Ionicons name="trash-outline" size={20} color="#e74c3c" />
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
        </View>

        {/* Synchronisation Airbnb, Booking… (même contenu que le site, src/components/ICalSyncPanel.tsx) */}
        <View style={styles.section}>
          <Text style={styles.syncTitle}>Synchroniser avec Airbnb, Booking…</Text>
          <Text style={styles.sectionSubtitle}>
            Pour éviter les doubles réservations, les calendriers se mettent à jour automatiquement dans les deux sens.
          </Text>

          <View style={styles.syncStep}>
            <Text style={styles.syncStepTitle}>1. Vos dates AkwaHome sur Airbnb ou Booking</Text>
            <Text style={styles.syncStepText}>
              Copiez ce lien et collez-le dans le calendrier d'Airbnb ou de Booking, option « Importer un calendrier ».
            </Text>
            <View style={styles.exportUrlContainer}>
              <Text style={styles.exportUrlText} numberOfLines={1}>
                {exportUrl}
              </Text>
              <TouchableOpacity style={styles.copyButton} onPress={handleCopyExportUrl}>
                <Ionicons name="copy-outline" size={18} color="#fff" />
                <Text style={styles.copyButtonText}>Copier</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={[styles.syncStep, styles.syncStepLast]}>
            <Text style={styles.syncStepTitle}>2. Vos réservations Airbnb ou Booking sur AkwaHome</Text>
            <Text style={styles.syncStepText}>
              Sur Airbnb ou Booking, choisissez « Exporter le calendrier », copiez le lien obtenu et collez-le ci-dessous.
              Les dates réservées là-bas seront bloquées ici.
            </Text>

            {icalLinks.map((link) => (
              <View key={link.id} style={styles.icalLinkCard}>
                <View style={styles.icalLinkInfo}>
                  <Text style={styles.icalLinkName}>{platformLabel(link.platform)}</Text>
                  <Text style={styles.syncDate}>
                    {link.last_synced_at
                      ? `Mis à jour le ${new Date(link.last_synced_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} à ${new Date(link.last_synced_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
                      : 'Pas encore importé'}
                  </Text>
                </View>
                <View style={styles.icalLinkActions}>
                  <TouchableOpacity
                    style={[styles.syncButton, { marginRight: 16 }]}
                    onPress={() => handleSyncCalendar(link.platform)}
                    disabled={icalLoading}
                    accessibilityLabel={`Mettre à jour ${platformLabel(link.platform)}`}
                  >
                    <Ionicons name="refresh" size={20} color="#475569" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={() => handleRemoveICalLink(link.id, link.platform)}
                    disabled={icalLoading}
                    accessibilityLabel={`Retirer ${platformLabel(link.platform)}`}
                  >
                    <Ionicons name="trash-outline" size={20} color="#94a3b8" />
                  </TouchableOpacity>
                </View>
              </View>
            ))}

            {freePlatforms.length > 0 && (showICalForm || icalLinks.length === 0) ? (
              <View style={styles.icalForm}>
                <View style={styles.platformRow}>
                  {freePlatforms.map((p) => (
                    <TouchableOpacity
                      key={p.value}
                      style={[styles.platformOption, icalPlatform === p.value && styles.platformOptionActive]}
                      onPress={() => setICalPlatform(p.value)}
                    >
                      <Text style={[styles.platformOptionText, icalPlatform === p.value && styles.platformOptionTextActive]}>
                        {p.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={[styles.textInput, { marginBottom: 10 }]}
                  value={icalUrl}
                  onChangeText={setICalUrl}
                  placeholder="https://www.airbnb.fr/calendar/ical/…"
                  placeholderTextColor="#94a3b8"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                />
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.blockButton, (!icalUrl.trim() || icalLoading) && { opacity: 0.5 }]}
                    onPress={handleAddICalLink}
                    disabled={icalLoading || !icalUrl.trim()}
                  >
                    {icalLoading ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.actionButtonText}>Ajouter</Text>
                    )}
                  </TouchableOpacity>
                  {icalLinks.length > 0 && (
                    <TouchableOpacity
                      style={[styles.actionButton, styles.cancelButton]}
                      onPress={() => {
                        setShowICalForm(false);
                        setICalUrl('');
                      }}
                    >
                      <Text style={styles.actionButtonText}>Annuler</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ) : (
              freePlatforms.length > 0 && (
                <TouchableOpacity style={styles.addICalButton} onPress={() => setShowICalForm(true)}>
                  <Ionicons name="add" size={18} color="#334155" />
                  <Text style={styles.addICalButtonText}>Ajouter un autre site</Text>
                </TouchableOpacity>
              )
            )}
          </View>
        </View>

      </ScrollView>
      <NightsSaveBar cal={cal} savedAt={savedAt} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  placeholder: {
    width: 40,
  },
  scrollView: {
    flex: 1,
  },
  calendarSection: {
    backgroundColor: '#fff',
    paddingBottom: 16,
    marginBottom: 12,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  monthTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    textTransform: 'capitalize',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayHeader: {
    width: '14.28%',
    alignItems: 'center',
    paddingVertical: 8,
  },
  dayHeaderText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e9ecef',
    backgroundColor: '#fff',
  },
  dayCellPast: {
    backgroundColor: '#f5f5f5',
    opacity: 0.5,
  },
  dayCellReserved: {
    backgroundColor: '#fff3e0',
    borderColor: '#e67e22',
    borderWidth: 2,
  },
  dayCellBlocked: {
    backgroundColor: '#ffebee',
    borderColor: '#e74c3c',
    borderWidth: 2,
  },
  dayCellSynced: {
    backgroundColor: '#f3f0ff',
    borderColor: '#6c5ce7',
    borderWidth: 2,
  },
  dayCellCustomPrice: {
    borderWidth: 2,
    borderColor: '#2ecc71',
  },
  dayCellSelected: {
    backgroundColor: '#e3f2fd',
    borderColor: '#2196F3',
  },
  dayCellStart: {
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
  },
  dayCellEnd: {
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
  },
  dayText: {
    fontSize: 14,
    color: '#333',
  },
  dayTextPast: {
    color: '#999',
  },
  dayTextReserved: {
    color: '#e67e22',
    fontWeight: '600',
  },
  dayTextBlocked: {
    color: '#e74c3c',
    fontWeight: '600',
  },
  dayTextSynced: {
    color: '#6c5ce7',
    fontWeight: '600',
  },
  dayTextSelected: {
    color: '#2196F3',
    fontWeight: 'bold',
  },
  priceText: {
    fontSize: 8,
    color: '#3498db',
    fontWeight: 'bold',
    marginTop: 2,
  },
  priceTextCustom: {
    color: '#2ecc71',
  },
  selectionSection: {
    margin: 20,
    marginTop: 0,
  },
  selectionCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 15,
    marginBottom: 15,
    borderWidth: 2,
    borderColor: '#2196F3',
  },
  selectionCardActive: {
    borderColor: '#ffc107',
    backgroundColor: '#fffbf0',
  },
  selectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 8,
  },
  selectionDate: {
    fontSize: 14,
    color: '#666',
    marginBottom: 4,
  },
  selectionDays: {
    fontSize: 12,
    color: '#2196F3',
    marginTop: 4,
  },
  inputSection: {
    marginBottom: 15,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  textInput: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e9ecef',
    fontSize: 14,
  },
  hint: {
    fontSize: 12,
    color: '#666',
    marginTop: 4,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
  },
  blockButton: {
    backgroundColor: '#e74c3c',
  },
  priceButton: {
    backgroundColor: '#2ecc71',
  },
  cancelButton: {
    backgroundColor: '#95a5a6',
    flex: 0,
    paddingHorizontal: 20,
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  section: {
    backgroundColor: '#fff',
    margin: 20,
    marginTop: 0,
    borderRadius: 12,
    padding: 15,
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
    marginBottom: 15,
  },
  periodCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    backgroundColor: '#f8f9fa',
    borderRadius: 8,
    marginBottom: 8,
  },
  periodInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeReserved: {
    backgroundColor: '#e67e22',
  },
  badgeBlocked: {
    backgroundColor: '#e74c3c',
  },
  badgeSynced: {
    backgroundColor: '#6c5ce7',
  },
  badgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
  },
  periodDate: {
    fontSize: 14,
    color: '#333',
  },
  emptyText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    paddingVertical: 20,
  },
  priceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    backgroundColor: '#e3f2fd',
    borderRadius: 8,
    marginBottom: 8,
  },
  priceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  priceBadge: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  priceBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
  },
  priceDate: {
    fontSize: 14,
    color: '#333',
  },
  legend: {
    gap: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  legendColor: {
    width: 20,
    height: 20,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 14,
    color: '#666',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionSubtitle: {
    fontSize: 13,
    color: '#666',
    marginBottom: 16,
    lineHeight: 18,
  },
  addICalButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#fff',
  },
  addICalButtonText: {
    fontSize: 14,
    color: '#334155',
    fontWeight: '500',
    marginLeft: 8,
  },
  icalForm: {
    marginTop: 4,
  },
  platformSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  platformOption: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#ddd',
    backgroundColor: '#fff',
  },
  platformOptionActive: {
    borderColor: '#e67e22',
    backgroundColor: '#fff5f0',
  },
  platformOptionText: {
    fontSize: 13,
    color: '#666',
    fontWeight: '500',
  },
  platformOptionTextActive: {
    color: '#e67e22',
  },
  icalLinksList: {
    marginTop: 16,
  },
  subsectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  icalLinkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e9ecef',
    borderRadius: 8,
    backgroundColor: '#fff',
  },
  icalLinkInfo: {
    flex: 1,
  },
  platformBadge: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 4,
    backgroundColor: '#f0f0f0',
    marginBottom: 4,
  },
  platformBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#333',
    textTransform: 'capitalize',
  },
  syncDate: {
    fontSize: 11,
    color: '#999',
    marginTop: 4,
  },
  icalLinkActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  syncButton: {
    padding: 8,
  },
  deleteButton: {
    padding: 8,
  },
  dayCellAvailable: {
    backgroundColor: '#4CAF50',
    borderColor: '#4CAF50',
  },
  dayTextAvailable: {
    color: '#fff',
    fontWeight: '600',
  },
  syncTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4,
  },
  syncStep: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 14,
    paddingBottom: 14,
  },
  syncStepLast: {
    paddingBottom: 0,
  },
  syncStepTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
    marginBottom: 4,
  },
  syncStepText: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 19,
    marginBottom: 10,
  },
  icalLinkName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
  },
  platformRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  exportUrlContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    paddingVertical: 6,
    paddingLeft: 12,
    paddingRight: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  exportUrlText: {
    flex: 1,
    fontSize: 12,
    color: '#666',
    marginRight: 8,
  },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#e67e22',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    gap: 6,
  },
  copyButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default PropertyCalendarScreen;

