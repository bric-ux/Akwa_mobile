import React, { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../services/supabase';
import { ReportModal } from '../components/ReportModal';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  Dimensions,
  RefreshControl,
  BackHandler,
  Image,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AttachButton, PendingMediaTray, ProposeListingButton, ProtectionBanner, sendPendingMedia } from '../components/messaging/ChatTools';
import type { ImagePickerAsset } from 'expo-image-picker';
import { MAX_MEDIA_PER_SEND } from '../lib/messageAttachments';
import ChatImageViewer from '../components/messaging/ChatImageViewer';
import type { MessageExtra } from '../hooks/useMessaging';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../services/AuthContext';
import { useMessaging } from '../hooks/useMessaging';
import { Conversation, Message } from '../types';
import ConversationList from '../components/ConversationList';
import MessageBubble from '../components/MessageBubble';
import { useLanguage } from '../contexts/LanguageContext';
import BottomNavigationBar from '../components/BottomNavigationBar';
import GuestModePlaceholder from '../components/GuestModePlaceholder';
import { akwaHomeLogo } from '../utils/brandLogo';
import { useTabNotificationBadges } from '../contexts/TabNotificationBadgesContext';
import { listMyTrips, type TripSummary } from '../services/trips';
import {
  AKWAHOME_SUPPORT_READONLY,
  AKWAHOME_SUPPORT_SUBTITLE,
  AKWAHOME_SUPPORT_TITLE,
  isAdminSupportConversation,
} from '../constants/supportMessaging';
import { FLOATING_TAB_BAR_OPTIONS } from '../navigation/floatingTabBar';

const { height: screenHeight } = Dimensions.get('window');

const MessagingScreen: React.FC = () => {
  const navigation = useNavigation();
  const [myTrips, setMyTrips] = useState<TripSummary[]>([]);
  useFocusEffect(
    useCallback(() => {
      listMyTrips().then(setMyTrips).catch(() => {});
    }, []),
  );
  const route = useRoute();
  const { t } = useLanguage();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  
  // Détecter si on est dans le TabNavigator (MessagingTab) ou dans le Stack (Messaging)
  // Si route.name est 'MessagingTab', on est dans le TabNavigator et on ne doit pas afficher le BottomNavigationBar
  // Si route.name est 'Messaging', on est dans le Stack et on doit afficher le BottomNavigationBar
  const isInTabNavigator =
    route.name === 'MessagingTab' ||
    route.name === 'HostMessagingTab' ||
    route.name === 'VehicleOwnerMessagingTab' ||
    route.name === 'VehicleMessagingTab' ||
    route.name === 'MonthlyRentalMessagesTab' ||
    route.name === 'HotelMessagesTab';
  
  // Récupérer l'ID de conversation et de propriété depuis les paramètres de navigation
  const conversationId = (route.params as any)?.conversationId;
  const propertyId = (route.params as any)?.propertyId;
  const vehicleId = (route.params as any)?.vehicleId;
  const {
    conversations,
    messages,
    loading,
    sending,
    error,
    loadConversations,
    loadMessages,
    sendMessage,
    markMessagesAsRead,
    setupRealtimeSubscription,
    clearUnreadForConversation,
    clearMessages
  } = useMessaging();
  const { refresh: refreshTabBadges } = useTabNotificationBadges();

  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  /** Voyageur : prénoms des co-hôtes de la conversation ouverte (user_id → prénom). */
  const [cohostNames, setCohostNames] = useState<Record<string, string>>({});
  const cohostNamesConvId =
    selectedConversation && user && selectedConversation.guest_id === user.id ? selectedConversation.id : null;
  useEffect(() => {
    setCohostNames({});
    if (!cohostNamesConvId) return;
    let cancelled = false;
    (supabase as any)
      .rpc('conversation_cohost_names', { p_conversation_id: cohostNamesConvId })
      .then(({ data, error }: { data: { user_id: string; first_name: string }[] | null; error: unknown }) => {
        if (cancelled || error || !data) return;
        setCohostNames(Object.fromEntries(data.map((r) => [r.user_id, r.first_name])));
      });
    return () => {
      cancelled = true;
    };
  }, [cohostNamesConvId]);
  const [reportOpen, setReportOpen] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [showConversations, setShowConversations] = useState(true);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [openedFromParam, setOpenedFromParam] = useState(false);
  const [phoneError, setPhoneError] = useState(false);

  // Fil ouvert : la barre flottante passerait sur la zone de saisie, on la masque.
  useEffect(() => {
    if (!isInTabNavigator) return;
    (navigation as any).setOptions({
      tabBarStyle: showConversations ? FLOATING_TAB_BAR_OPTIONS.tabBarStyle : { display: 'none' },
    });
  }, [showConversations, isInTabNavigator, navigation]);
  
  const [pendingMedia, setPendingMedia] = useState<ImagePickerAsset[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [mediaProgress, setMediaProgress] = useState<{ done: number; total: number } | null>(null);
  const flatListRef = useRef<FlatList>(null);
  const inputRef = useRef<TextInput>(null);
  const hasOpenedConversationRef = useRef<string | null>(null);
  /** Réinitialisé au retour liste pour forcer loadMessages à la réouverture (évite fil vide / obsolète) */
  const lastLoadedConversationId = useRef<string | null>(null);

  // Charger les conversations au montage
  useEffect(() => {
    if (user) {
      console.log('📱 [MessagingScreen] Chargement des conversations pour l\'utilisateur:', user.id);
      loadConversations(user.id);
    }
  }, [user, loadConversations]);

  // Ouvrir automatiquement une conversation si un ID est fourni
  useEffect(() => {
    if (conversationId && hasOpenedConversationRef.current !== conversationId) {
      // Si on a des conversations, chercher dedans
      if (conversations.length > 0) {
        const conversation = conversations.find(conv => conv.id === conversationId);
        if (conversation) {
          console.log('🎯 [MessagingScreen] Ouverture automatique de la conversation:', conversationId);
          hasOpenedConversationRef.current = conversationId;
          // Réinitialiser le dernier chargé pour forcer le rechargement
          lastLoadedConversationId.current = null;
          // Vérifier si on vient d'un paramètre (propertyId ou vehicleId)
          if (propertyId || vehicleId) {
            setOpenedFromParam(true);
          }
          // Mettre à jour les états de manière synchrone pour éviter les tremblements
          setShowConversations(false);
          // Utiliser requestAnimationFrame pour éviter les conflits de state
          requestAnimationFrame(() => {
            setSelectedConversation(conversation);
          });
          return;
        }
      }
      
      // Si la conversation n'est pas trouvée, créer une conversation temporaire
      console.log('⚠️ [MessagingScreen] Conversation non trouvée dans la liste, création temporaire...');
      if (user) {
        // Créer une conversation temporaire pour permettre l'ouverture immédiate
        const tempConversation: Conversation = {
          id: conversationId,
          guest_id: user.id,
          host_id: '', // Sera mis à jour après le rechargement
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        
        if (vehicleId) {
          (tempConversation as any).vehicle_id = vehicleId;
        }
        if (propertyId) {
          (tempConversation as any).property_id = propertyId;
        }
        
        hasOpenedConversationRef.current = conversationId;
        if (propertyId || vehicleId) {
          setOpenedFromParam(true);
        }
        setShowConversations(false);
        requestAnimationFrame(() => {
          setSelectedConversation(tempConversation as Conversation);
        });
        
        // Recharger les conversations en arrière-plan pour obtenir les vraies données
        loadConversations(user.id);
      }
    }
  }, [conversationId, conversations, propertyId, vehicleId, user, loadConversations]);

  // Mettre à jour la conversation sélectionnée si elle est chargée après une création temporaire
  useEffect(() => {
    if (selectedConversation && conversationId && selectedConversation.id === conversationId && conversations.length > 0) {
      const realConversation = conversations.find(conv => conv.id === conversationId);
      if (realConversation && (!selectedConversation.host_id || selectedConversation.host_id === '')) {
        // Mettre à jour avec la vraie conversation si elle est maintenant disponible
        console.log('🔄 [MessagingScreen] Mise à jour de la conversation temporaire avec les vraies données');
        setSelectedConversation(realConversation);
      }
    }
  }, [conversations, selectedConversation, conversationId]);

  // Réinitialiser openedFromParam quand on revient à la liste des conversations
  useEffect(() => {
    if (showConversations && openedFromParam) {
      setOpenedFromParam(false);
    }
  }, [showConversations, openedFromParam]);

  // Réinitialiser l'état quand l'écran perd le focus (quand on fait goBack)
  useFocusEffect(
    useCallback(() => {
      refreshTabBadges();
      return () => {
        // Quand l'écran perd le focus (on quitte), réinitialiser si on était dans une conversation ouverte depuis une propriété
        if (openedFromParam) {
          setOpenedFromParam(false);
          lastLoadedConversationId.current = null;
          clearMessages();
          setSelectedConversation(null);
          setShowConversations(true);
        }
      };
    }, [openedFromParam, clearMessages, refreshTabBadges])
  );

  // Configuration du temps réel
  useEffect(() => {
    if (user) {
      console.log('🔔 Configuration du temps réel pour l\'utilisateur:', user.id);
      const cleanup = setupRealtimeSubscription(user.id);
      return cleanup;
    }
  }, [user, setupRealtimeSubscription]);

  // Charger les messages quand une conversation est sélectionnée
  useEffect(() => {
    if (selectedConversation && user && selectedConversation.id) {
      const conversationId = selectedConversation.id;
      // Ne charger que si ce n'est pas déjà chargé
      if (lastLoadedConversationId.current !== conversationId) {
        lastLoadedConversationId.current = conversationId;
        const loadAndMark = async () => {
          console.log('📨 [MessagingScreen] Chargement des messages pour:', conversationId);
          await loadMessages(conversationId);
          // Marquer comme lus après avoir chargé les messages
          await markMessagesAsRead(conversationId, user.id);
          refreshTabBadges();
        };
        loadAndMark();
      }
    }
  }, [selectedConversation?.id, user, loadMessages, markMessagesAsRead, refreshTabBadges]);

  // Auto-scroll vers le bas quand de nouveaux messages arrivent
  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages]);

  const handleSelectConversation = (conversation: Conversation) => {
    setSelectedConversation(conversation);
    setShowConversations(false);
    // Clear badge immédiatement côté UI
    clearUnreadForConversation(conversation.id);
  };

  // Fonction pour détecter les numéros de téléphone dans le texte
  const containsPhoneNumber = (text: string): boolean => {
    // Détecter les numéros de 8 à 15 chiffres consécutifs (même dans le texte)
    // Exemples: "bonjour voici 0707424857", "appelez-moi au 01 23 45 67 89", etc.
    const phoneRegex = /\d{8,15}/g;
    
    // Vérifier si le texte contient un numéro de téléphone
    if (phoneRegex.test(text)) {
      return true;
    }
    
    // Détecter les formats avec séparateurs (01 23 45 67 89, 01-23-45-67-89, 01.23.45.67.89, etc.)
    // Au moins 8 chiffres au total avec des séparateurs optionnels
    const formattedPhoneRegex = /\d{2}[\s\-\.]\d{2}[\s\-\.]\d{2}[\s\-\.]\d{2}[\s\-\.]?\d{0,2}/g;
    if (formattedPhoneRegex.test(text)) {
      return true;
    }
    
    // Détecter les formats avec indicatif pays (+33, 0033, 33, +225, 00225, 225)
    // Exemples: +33 1 23 45 67 89, 0033 1 23 45 67 89, 33 1 23 45 67 89, +225 07 07 42 48 57
    const withCountryCodeRegex = /(\+33|0033|33|\+225|00225|225)[\s\-\.]?[1-9][\s\-\.]?\d{2}[\s\-\.]?\d{2}[\s\-\.]?\d{2}[\s\-\.]?\d{2}/g;
    if (withCountryCodeRegex.test(text)) {
      return true;
    }
    
    // Détecter les numéros avec préfixes courants (07, 01, 02, etc. pour la Côte d'Ivoire et la France)
    const prefixRegex = /(07|01|02|03|04|05|06|09)[\s\-\.]?\d{2}[\s\-\.]?\d{2}[\s\-\.]?\d{2}[\s\-\.]?\d{2}/g;
    if (prefixRegex.test(text)) {
      return true;
    }
    
    return false;
  };

  // Fermer le popup si le numéro est retiré du message
  useEffect(() => {
    if (phoneError && newMessage) {
      const hasPhone = containsPhoneNumber(newMessage);
      if (!hasPhone) {
        setPhoneError(false);
      }
    }
  }, [newMessage, phoneError]);

  const handleSendMessage = async () => {
    if ((!newMessage.trim() && pendingMedia.length === 0) || !selectedConversation || !user || sending || mediaProgress) {
      return;
    }
    // Photos / vidéos sélectionnées : envoyées d'abord, une par message, puis le texte s'il y en a.
    if (pendingMedia.length > 0) {
      const items = pendingMedia;
      setMediaProgress({ done: 0, total: items.length });
      try {
        await sendPendingMedia(selectedConversation.id, user.id, items, sendExtra, (done) =>
          setMediaProgress({ done, total: items.length }),
        );
        setPendingMedia([]);
      } catch (e) {
        Alert.alert('Envoi impossible', e instanceof Error ? e.message : String(e));
        setMediaProgress(null);
        return;
      }
      setMediaProgress(null);
      if (!newMessage.trim()) return;
    }
    // Fil « Service AkwaHome » : le voyageur peut répondre à l'équipe.
    if (isAdminSupportConversation(selectedConversation) && user.id !== selectedConversation.guest_id) {
      return;
    }

    // Vérifier si le message contient un numéro de téléphone
    if (!isAdminSupportConversation(selectedConversation) && containsPhoneNumber(newMessage)) {
      Alert.alert(
        t('messages.phoneDetected'),
        t('messages.phoneDetectedDesc'),
        [
          {
            text: t('messages.phoneDetectedOk'),
            onPress: () => setPhoneError(false),
            style: 'default',
          },
        ]
      );
      setPhoneError(true);
      return;
    }

    try {
      await sendMessage(selectedConversation.id, newMessage, user.id);
      setNewMessage('');
      setPhoneError(false);
    } catch (err) {
      Alert.alert(t('common.error'), t('messages.sendError'));
    }
  };

  const sendExtra = async (text: string, extra: MessageExtra) => {
    if (!selectedConversation || !user) return;
    await sendMessage(selectedConversation.id, text, user.id, extra);
  };

  const handleBackToConversations = useCallback(() => {
    // Retour vers la fiche seulement si on est arrivé depuis une annonce (paramètre de navigation).
    const listingPropertyId = propertyId ?? null;
    const listingVehicleId = vehicleId ?? null;

    const resetChatState = () => {
      hasOpenedConversationRef.current = null;
      lastLoadedConversationId.current = null;
      clearMessages();
      setSelectedConversation(null);
      setShowConversations(true);
      setOpenedFromParam(false);
      setPendingMedia([]);
    };

    const returnToListing = () => {
      resetChatState();
      if (listingPropertyId) {
        const state = navigation.getState();
        const propertyDetailsIndex = state.routes.findIndex((r) => r.name === 'PropertyDetails');
        const messagingIndex = state.routes.findIndex((r) => r.name === 'Messaging');
        if (
          route.name === 'Messaging' &&
          propertyDetailsIndex >= 0 &&
          messagingIndex > propertyDetailsIndex
        ) {
          navigation.goBack();
          return;
        }
        (navigation as any).navigate('PropertyDetails', { propertyId: listingPropertyId });
        return;
      }
      if (listingVehicleId) {
        const state = navigation.getState();
        const vehicleDetailsIndex = state.routes.findIndex((r) => r.name === 'VehicleDetails');
        const messagingIndex = state.routes.findIndex((r) => r.name === 'Messaging');
        if (
          route.name === 'Messaging' &&
          vehicleDetailsIndex >= 0 &&
          messagingIndex > vehicleDetailsIndex
        ) {
          navigation.goBack();
          return;
        }
        (navigation as any).navigate('VehicleDetails', { vehicleId: listingVehicleId });
      }
    };

    console.log('🔙 [MessagingScreen] handleBackToConversations', {
      openedFromParam,
      listingPropertyId,
      listingVehicleId,
      routeName: route.name,
      showConversations,
    });

    // Quitter le fil : revenir à la fiche si on vient d'une annonce
    if (!showConversations) {
      if (listingPropertyId || listingVehicleId) {
        returnToListing();
        return;
      }
      resetChatState();
      return;
    }

    // Liste des conversations sur la pile racine
    if (route.name === 'Messaging') {
      resetChatState();
      navigation.goBack();
    }
  }, [
    propertyId,
    vehicleId,
    selectedConversation,
    showConversations,
    openedFromParam,
    route.name,
    navigation,
    clearMessages,
  ]);

  useFocusEffect(
    useCallback(() => {
      const onHardwareBack = () => {
        if (!showConversations && selectedConversation) {
          handleBackToConversations();
          return true;
        }
        if (route.name === 'Messaging' && showConversations) {
          navigation.goBack();
          return true;
        }
        return false;
      };

      const subscription = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
      return () => subscription.remove();
    }, [showConversations, selectedConversation, route.name, navigation, handleBackToConversations])
  );

  const handleRefresh = async () => {
    if (!user) return;
    
    setRefreshing(true);
    try {
      await loadConversations(user.id);
    } catch (error) {
      console.error('Erreur lors de l\'actualisation:', error);
    } finally {
      setRefreshing(false);
    }
  };

  const getOtherUserName = (conversation: Conversation) => {
    if (isAdminSupportConversation(conversation)) {
      return AKWAHOME_SUPPORT_TITLE;
    }
    if (user?.id === conversation.guest_id) {
      if (!conversation.host_profile) return t('messaging.host');
      const firstName = String(conversation.host_profile.first_name ?? '').trim();
      const lastName = String(conversation.host_profile.last_name ?? '').trim();
      const fullName = `${firstName} ${lastName}`.trim();
      return fullName || t('messaging.host');
    }
    if (!conversation.guest_profile) return t('messaging.guest');
    const firstName = String(conversation.guest_profile.first_name ?? '').trim();
    const lastName = String(conversation.guest_profile.last_name ?? '').trim();
    const fullName = `${firstName} ${lastName}`.trim();
    return fullName || t('messaging.guest');
  };

  if (!user) {
    return (
      <GuestModePlaceholder
        icon="chatbubbles-outline"
        titleKey="guest.messagesTitle"
        subtitleKey="guest.messagesSubtitle"
        isInTabNavigator={isInTabNavigator}
        bottomNavScreen="messages"
      />
    );
  }

  // Photos de la conversation, dans l'ordre, pour la visionneuse plein écran.
  const chatImages = messages
    .filter((m: Message) => m.message_type === 'image' && !!m.file_url)
    .map((m: Message) => ({ id: m.id, uri: m.file_url as string }));

  const renderMessage = ({ item }: { item: Message }) => {
    const conv = selectedConversation;
    const isMe = item.sender_id === user?.id;
    const support = !conv || isAdminSupportConversation(conv);
    const viewerIsGuest = !!conv && user?.id === conv.guest_id;
    const fromGuest = !!conv && item.sender_id === conv.guest_id;
    const fromHost = !!conv && item.sender_id === conv.host_id;
    // Côté hôte/co-hôte : les messages des autres membres de l'équipe vont à droite.
    const isTeam = !support && !isMe && !viewerIsGuest && !fromGuest;
    const firstName = (item.sender_name || '').split(' ')[0];
    const label = support
      ? undefined
      : isTeam
        ? `${firstName && firstName !== 'Utilisateur' ? `${firstName} · ` : ''}${fromHost ? 'hôte' : 'co-hôte'}`
        : viewerIsGuest && !isMe && !fromHost
          ? cohostNames[item.sender_id]
            ? `${cohostNames[item.sender_id]} · co-hôte`
            : 'Co-hôte'
          : undefined;
    return (
      <MessageBubble
        message={item}
        isOwn={isMe}
        isTeam={isTeam}
        label={label}
        showAvatar={false}
        onPress={
          item.message_type === 'image' && item.file_url
            ? () => {
                const i = chatImages.findIndex((img) => img.id === item.id);
                setViewerIndex(i >= 0 ? i : 0);
              }
            : undefined
        }
      />
    );
  };

  const renderConversationList = () => (
    <View style={styles.conversationContainer}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <Text style={styles.headerTitle}>{t('messaging.title')}</Text>
        <TouchableOpacity
          style={styles.searchButton}
            onPress={() => Alert.alert(t('search.title'), t('messages.comingSoon'))}
        >
          <Ionicons name="search" size={24} color="#007AFF" />
        </TouchableOpacity>
      </View>

      {/* Voyages de groupe : chaque voyage s'ouvre directement (le code ne sert qu'à rejoindre). */}
      {myTrips.length > 0 ? (
        <View style={styles.tripsBox}>
          <View style={styles.tripsHead}>
            <Text style={styles.tripsHeadText}>🌴 VOYAGES DE GROUPE</Text>
            <TouchableOpacity onPress={() => (navigation as any).navigate('Trips', { create: true })} hitSlop={8}>
              <Text style={styles.tripsHeadLink}>+ Nouveau</Text>
            </TouchableOpacity>
          </View>
          {myTrips.slice(0, 4).map((trip) => (
            <TouchableOpacity key={trip.id} style={styles.tripRow} onPress={() => (navigation as any).navigate('Trip', { id: trip.id })}>
              <View style={styles.tripsIcon}>
                <Text style={{ fontSize: 18 }}>🌴</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.tripsTitle} numberOfLines={1}>{trip.name}</Text>
                <Text style={[styles.tripsSub, trip.unread > 0 && { color: '#0f172a', fontWeight: '600' }]} numberOfLines={1}>
                  {trip.last_message ?? `${trip.member_count} membre${trip.member_count > 1 ? 's' : ''}`}
                </Text>
              </View>
              {trip.unread > 0 ? (
                <View style={styles.tripsBadge}>
                  <Text style={styles.tripsBadgeText}>{trip.unread}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          ))}
          {myTrips.length > 4 ? (
            <TouchableOpacity style={styles.tripRow} onPress={() => (navigation as any).navigate('Trips')}>
              <Text style={[styles.tripsHeadLink, { flex: 1, textAlign: 'center', color: '#334155' }]}>Tous mes voyages ({myTrips.length})</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <TouchableOpacity style={styles.tripsEntry} onPress={() => (navigation as any).navigate('Trips')}>
          <View style={styles.tripsIcon}>
            <Text style={{ fontSize: 20 }}>🌴</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.tripsTitle}>Voyages de groupe</Text>
            <Text style={styles.tripsSub} numberOfLines={1}>
              Invitez vos amis, choisissez ensemble, chacun paie sa part
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
        </TouchableOpacity>
      )}

      <ConversationList
        conversations={
          route.name === 'HostMessagingTab'
            ? conversations
            : conversations.filter((c) => !user || c.guest_id === user.id || c.host_id === user.id)
        }
        onSelectConversation={handleSelectConversation}
        onOpenOffer={(conv) => {
          if (isAdminSupportConversation(conv)) return;
          if (conv.property?.id) {
            (navigation as any).navigate('PropertyDetails', { propertyId: conv.property.id });
          } else if (conv.vehicle?.id) {
            (navigation as any).navigate('VehicleDetails', { vehicleId: conv.vehicle.id });
          }
        }}
        loading={loading}
        currentUserId={user?.id}
        onRefresh={handleRefresh}
        refreshing={refreshing}
      />
    </View>
  );

  const renderChatView = () => {
    if (!selectedConversation) return null;

    return (
      <KeyboardAvoidingView
        style={styles.chatContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        {/* Header de la conversation */}
        <View style={styles.chatHeader}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={handleBackToConversations}
          >
            <Ionicons name="arrow-back" size={24} color="#007AFF" />
          </TouchableOpacity>

          {isAdminSupportConversation(selectedConversation) ? (
            <Image source={akwaHomeLogo} style={styles.supportLogo} resizeMode="cover" />
          ) : null}
          
          <View style={styles.chatHeaderInfo}>
            <Text style={styles.chatTitle} numberOfLines={1}>
              {getOtherUserName(selectedConversation)}
            </Text>
            {isAdminSupportConversation(selectedConversation) ? (
              <Text style={styles.chatSubtitle} numberOfLines={1}>
                {AKWAHOME_SUPPORT_SUBTITLE}
              </Text>
            ) : (selectedConversation.property?.id || selectedConversation.vehicle?.id) ? (
              <TouchableOpacity
                onPress={() => {
                  if (selectedConversation.property?.id) {
                    (navigation as any).navigate('PropertyDetails', { propertyId: selectedConversation.property.id });
                  } else if (selectedConversation.vehicle?.id) {
                    (navigation as any).navigate('VehicleDetails', { vehicleId: selectedConversation.vehicle.id });
                  }
                }}
                activeOpacity={0.7}
                style={styles.chatSubtitleTouchable}
              >
                <Text style={styles.chatSubtitleLink} numberOfLines={1}>
                  {selectedConversation.property?.title
                    ? selectedConversation.property.title
                    : selectedConversation.vehicle
                      ? `${selectedConversation.vehicle.brand} ${selectedConversation.vehicle.model}${selectedConversation.vehicle.year ? ` (${selectedConversation.vehicle.year})` : ''}`.trim() || (selectedConversation.vehicle as any)?.title || t('messages.property')
                      : t('messages.property')}
                </Text>
                <Ionicons name="open-outline" size={14} color="#007AFF" style={styles.chatSubtitleIcon} />
              </TouchableOpacity>
            ) : (
              <Text style={styles.chatSubtitle} numberOfLines={1}>
                {selectedConversation.property?.title
                  ? selectedConversation.property.title
                  : selectedConversation.vehicle
                    ? `${selectedConversation.vehicle.brand} ${selectedConversation.vehicle.model}${selectedConversation.vehicle.year ? ` (${selectedConversation.vehicle.year})` : ''}`
                    : t('messages.property')}
              </Text>
            )}
          </View>
          {!isAdminSupportConversation(selectedConversation) ? (
            <TouchableOpacity onPress={() => setReportOpen(true)} hitSlop={10} style={{ padding: 8 }}>
              <Ionicons name="flag-outline" size={20} color="#666" />
            </TouchableOpacity>
          ) : null}
          <ReportModal
            visible={reportOpen}
            onClose={() => setReportOpen(false)}
            targetType="conversation"
            targetId={selectedConversation.id}
          />
        </View>

        {!isAdminSupportConversation(selectedConversation) ? (
          <ProtectionBanner viewerIsGuest={user?.id === selectedConversation.guest_id} />
        ) : null}

        {/* Messages */}
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          style={styles.messagesList}
          contentContainerStyle={styles.messagesContent}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
          refreshControl={
          <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={['#007AFF']}
              tintColor="#007AFF"
            />
          }
        />

        {/* Zone de saisie (fil support : seul le voyageur écrit ici ; l'équipe répond depuis l'admin) */}
        {isAdminSupportConversation(selectedConversation) && user?.id !== selectedConversation.guest_id ? (
          <View style={styles.supportNotice}>
            <Text style={styles.supportNoticeText}>{AKWAHOME_SUPPORT_READONLY}</Text>
          </View>
        ) : (
        <>
        <PendingMediaTray
          items={pendingMedia}
          uploading={mediaProgress}
          onRemove={(i) => setPendingMedia((prev) => prev.filter((_, j) => j !== i))}
        />
        <View style={styles.inputContainer}>
          <View style={styles.inputWrapper}>
            {!isAdminSupportConversation(selectedConversation) && user ? (
              <AttachButton
                onPick={(assets) => setPendingMedia((prev) => [...prev, ...assets].slice(0, MAX_MEDIA_PER_SEND))}
                remaining={MAX_MEDIA_PER_SEND - pendingMedia.length}
                disabled={sending || !!mediaProgress}
              />
            ) : null}
            {!isAdminSupportConversation(selectedConversation) && (selectedConversation as any).property_id && user && user.id !== selectedConversation.guest_id ? (
              <ProposeListingButton hostId={selectedConversation.host_id} onSend={sendExtra} disabled={sending} />
            ) : null}
            <TextInput
              ref={inputRef}
              style={styles.textInput}
              value={newMessage}
              onChangeText={setNewMessage}
              placeholder={t('messaging.placeholder')}
              multiline
              maxLength={1000}
              returnKeyType="send"
              onSubmitEditing={handleSendMessage}
            />
            
            <TouchableOpacity
              style={[
                styles.sendButton,
                ((!newMessage.trim() && pendingMedia.length === 0) || sending || !!mediaProgress) && styles.sendButtonDisabled
              ]}
              onPress={handleSendMessage}
              disabled={(!newMessage.trim() && pendingMedia.length === 0) || sending || !!mediaProgress}
            >
              {sending || mediaProgress ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Ionicons name="send" size={20} color="#fff" />
              )}
            </TouchableOpacity>
          </View>
        </View>
        </>
        )}
        <ChatImageViewer images={chatImages} index={viewerIndex} onClose={() => setViewerIndex(null)} />
      </KeyboardAvoidingView>
    );
  };

  if (error) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.errorContainer}>
          <Ionicons name="alert-circle" size={64} color="#FF3B30" />
          <Text style={styles.errorTitle}>{t('common.error')}</Text>
          <Text style={styles.errorMessage}>{String(error ?? t('common.errorOccurred'))}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => user && loadConversations(user.id)}
          >
            <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      {showConversations ? renderConversationList() : renderChatView()}
      
      {/* Menu de navigation en bas - seulement si on est dans le Stack, pas dans le TabNavigator */}
      {showConversations && !isInTabNavigator && <BottomNavigationBar activeScreen="messages" />}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  tripsEntry: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginTop: 8, marginBottom: 4, padding: 12,
    borderRadius: 16, backgroundColor: 'rgba(46,125,50,0.07)', borderWidth: 1, borderColor: 'rgba(46,125,50,0.2)',
  },
  tripsBox: { marginHorizontal: 12, marginTop: 8, marginBottom: 4, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(46,125,50,0.2)', backgroundColor: '#fff' },
  tripsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: 'rgba(46,125,50,0.07)' },
  tripsHeadText: { fontSize: 12, fontWeight: '800', color: '#2E7D32', letterSpacing: 0.4 },
  tripsHeadLink: { fontSize: 13, fontWeight: '700', color: '#2E7D32' },
  tripRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  tripsIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#2E7D32', alignItems: 'center', justifyContent: 'center' },
  tripsTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  tripsSub: { fontSize: 13, color: '#475569', marginTop: 1 },
  tripsBadge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: '#2E7D32', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  tripsBadgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  container: {
    flex: 1,
    backgroundColor: '#f8f9fa',
  },
  conversationContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    marginTop: 0, // S'assurer qu'il n'y a pas d'espace en haut
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#000',
    flex: 1, // Prendre l'espace disponible
  },
  searchButton: {
    padding: 8,
    marginLeft: 8, // Espacement depuis le titre
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatContainer: {
    flex: 1,
  },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  backButton: {
    padding: 8,
    marginRight: 8,
  },
  supportLogo: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 10,
  },
  chatHeaderInfo: {
    flex: 1,
  },
  chatTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#000',
  },
  chatSubtitle: {
    fontSize: 14,
    color: '#666',
    marginTop: 2,
  },
  chatSubtitleTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  chatSubtitleLink: {
    fontSize: 14,
    color: '#007AFF',
    textDecorationLine: 'underline',
  },
  chatSubtitleIcon: {
    marginLeft: 4,
  },
  messagesList: {
    flex: 1,
  },
  messagesContent: {
    paddingVertical: 16,
  },
  supportNotice: {
    backgroundColor: '#fafaf9',
    borderTopWidth: 1,
    borderTopColor: '#e7e5e4',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  supportNoticeText: {
    fontSize: 13,
    lineHeight: 18,
    color: '#57534e',
    textAlign: 'center',
  },
  inputContainer: {
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#f0f0f0',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 40,
  },
  textInput: {
    flex: 1,
    fontSize: 16,
    color: '#000',
    maxHeight: 100,
    paddingVertical: 8,
  },
  sendButton: {
    backgroundColor: '#007AFF',
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  sendButtonDisabled: {
    backgroundColor: '#ccc',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FF3B30',
    marginTop: 16,
    marginBottom: 8,
  },
  errorMessage: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 24,
  },
  retryButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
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
  exploreButton: {
    backgroundColor: '#2E7D32',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  exploreButtonText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: '600',
  },
});

export default MessagingScreen;