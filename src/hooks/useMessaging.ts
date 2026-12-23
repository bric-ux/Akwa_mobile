import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../services/supabase';
import { Conversation, Message } from '../types';
import { log, logError, logWarn } from '../utils/logger';
import { sendPushToUser } from '../services/pushNotificationService';
import { PUSH_TYPE_MESSAGE } from '../services/pushNavigation';
import {
  AKWAHOME_SUPPORT_KIND,
  AKWAHOME_SUPPORT_TITLE,
} from '../constants/supportMessaging';

/** Pièce jointe ou carte d'annonce envoyée avec un message. */
export type MessageExtra = {
  message_type: 'image' | 'video' | 'listing';
  file_url?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  metadata?: Record<string, unknown> | null;
};

export const useMessaging = () => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Charger les conversations de l'utilisateur
  const loadConversations = useCallback(async (userId: string) => {
    log('🔄 [useMessaging] Chargement des conversations pour:', userId);
    setLoading(true);
    setError(null);
    
    try {
      // Co-hôtes : conversations des logements co-gérés (aucun changement sans co-gestion).
      const { data: cohosted } = await (supabase as any).rpc('my_cohosted_properties');
      const cohostedIds: string[] = ((cohosted || []) as { property_id: string }[]).map((c) => c.property_id);
      const participantFilter =
        cohostedIds.length > 0
          ? `guest_id.eq.${userId},host_id.eq.${userId},property_id.in.(${cohostedIds.join(',')})`
          : `guest_id.eq.${userId},host_id.eq.${userId}`;
      // D'abord, testons une requête simple
      log('🔄 [useMessaging] Test requête simple...');
      const { data: simpleData, error: simpleError } = await supabase
        .from('conversations')
        .select('*')
        .or(participantFilter)
        .order('updated_at', { ascending: false });

      if (simpleError) {
        logError('❌ [useMessaging] Erreur requête simple:', simpleError);
        throw simpleError;
      }
      // Fils « Service AkwaHome » : visibles ici seulement par le voyageur concerné.
      // Côté équipe, ils se traitent dans Admin › Équipe AkwaHome (pas dans la messagerie personnelle).
      const keepThread = (c: { kind?: string | null; guest_id?: string | null }) =>
        c?.kind !== AKWAHOME_SUPPORT_KIND || c?.guest_id === userId;
      if (simpleData) simpleData.splice(0, simpleData.length, ...simpleData.filter(keepThread));

      log('✅ [useMessaging] Requête simple réussie:', simpleData?.length || 0, 'conversations');

      // Ensuite, testons la requête complète (comme sur le site web)
      log('🔄 [useMessaging] Test requête complète...');
      const { data, error } = await supabase
        .from('conversations')
        .select(`
          *,
          property:properties(
            id,
            title,
            images
          ),
          vehicle:vehicles(
            id,
            brand,
            model,
            year,
            images
          ),
          monthly_rental_listing:monthly_rental_listings(
            id,
            title,
            images
          ),
          host_profile:profiles!conversations_host_id_fkey(
            first_name,
            last_name,
            avatar_url
          ),
          guest_profile:profiles!conversations_guest_id_fkey(
            first_name,
            last_name,
            avatar_url
          )
        `)
        .or(participantFilter)
        .order('updated_at', { ascending: false });
      if (data) data.splice(0, data.length, ...(data as any[]).filter(keepThread));

      if (error) {
        console.error('❌ [useMessaging] Erreur requête complète, utilisation des données simples:', error);
        // Utiliser les données simples si la requête complète échoue
        const conversationsWithProfiles = await Promise.all(
          (simpleData || []).map(async (conv) => {
            try {
              const { data: lastMessageData, error: lastMessageError } = await supabase
                .from('conversation_messages')
                .select('*')
                .eq('conversation_id', conv.id)
                .order('created_at', { ascending: false })
                .limit(1)
                .single();

              if (lastMessageError && lastMessageError.code !== 'PGRST116') {
                console.error('❌ [useMessaging] Erreur lors du chargement du dernier message (simple):', lastMessageError);
              }

              return {
                ...conv,
                property: null,
                host_profile: null,
                guest_profile: null,
                last_message: lastMessageData || null
              };
            } catch (err) {
              console.error('❌ [useMessaging] Erreur lors du chargement du dernier message (simple) pour la conversation:', conv.id, err);
              return {
                ...conv,
                property: null,
                host_profile: null,
                guest_profile: null,
                last_message: null
              };
            }
          })
        );

        // Filtrer les conversations sans messages
        const conversationsWithMessages = conversationsWithProfiles.filter(conv => conv.last_message !== null);
        
        // Supprimer les conversations vides de la base de données
        const emptyConversationIds = conversationsWithProfiles
          .filter(conv => conv.last_message === null)
          .map(conv => conv.id);
        
        if (emptyConversationIds.length > 0) {
          console.log('🗑️ [useMessaging] Suppression de', emptyConversationIds.length, 'conversations vides');
          // Supprimer en arrière-plan sans bloquer
          supabase
            .from('conversations')
            .delete()
            .in('id', emptyConversationIds)
            .then(({ error }) => {
              if (error) {
                console.error('❌ [useMessaging] Erreur lors de la suppression des conversations vides:', error);
              } else {
                console.log('✅ [useMessaging] Conversations vides supprimées');
              }
            });
        }

        // Trier les conversations par date du dernier message (les plus récentes en haut)
        conversationsWithMessages.sort((a, b) => {
          const dateA = a.last_message?.created_at || a.updated_at || '';
          const dateB = b.last_message?.created_at || b.updated_at || '';
          return new Date(dateB).getTime() - new Date(dateA).getTime();
        });

        console.log('✅ [useMessaging] Conversations avec messages (filtrées):', conversationsWithMessages.length, 'sur', conversationsWithProfiles.length);
        setConversations(conversationsWithMessages);
        return;
      }

      console.log('✅ [useMessaging] Conversations chargées:', data?.length || 0);
      console.log('📋 [useMessaging] Détails des conversations:', data);
      
      // Charger les derniers messages pour chaque conversation
      const conversationsWithLastMessages = await Promise.all(
        (data || []).map(async (conversation) => {
          try {
            const { data: lastMessageData, error: lastMessageError } = await supabase
              .from('conversation_messages')
              .select('*')
              .eq('conversation_id', conversation.id)
              .order('created_at', { ascending: false })
              .limit(1)
              .single();

            if (lastMessageError && lastMessageError.code !== 'PGRST116') {
              console.error('❌ [useMessaging] Erreur lors du chargement du dernier message:', lastMessageError);
            }

            // Compter les messages non lus pour l'utilisateur courant
            let unread_count = 0;
            try {
              // Compter uniquement les messages reçus (non envoyés par l'utilisateur) et non lus
              const { data: unreadList, error: unreadError } = await supabase
                .from('conversation_messages')
                .select('id, read_at, sender_id')
                .eq('conversation_id', conversation.id)
                .neq('sender_id', userId)
                .is('read_at', null);

              if (unreadError) {
                console.warn('⚠️ [useMessaging] Erreur comptage non lus:', unreadError);
              } else {
                unread_count = (unreadList || []).length;
                // Log détaillé pour debug
                if (unread_count > 0) {
                  console.log(`📊 [useMessaging] Conversation ${conversation.id}: ${unread_count} messages non lus`);
                  console.log(`📊 [useMessaging] Messages non lus:`, unreadList?.map(m => ({ id: m.id, sender: m.sender_id, read_at: m.read_at })));
                } else {
                  console.log(`✅ [useMessaging] Conversation ${conversation.id}: 0 messages non lus`);
                }
              }
            } catch (ucErr) {
              console.warn('⚠️ [useMessaging] Comptage non lus (fallback):', ucErr);
              unread_count = 0;
            }

            return {
              ...conversation,
              last_message: lastMessageData || null,
              unread_count,
            };
          } catch (err) {
            console.error('❌ [useMessaging] Erreur lors du chargement du dernier message pour la conversation:', conversation.id, err);
            return {
              ...conversation,
              last_message: null,
              unread_count: 0,
            };
          }
        })
      );

      // Filtrer les conversations sans messages
      const conversationsWithMessages = conversationsWithLastMessages.filter(conv => conv.last_message !== null);
      
      // Supprimer les conversations vides de la base de données
      const emptyConversationIds = conversationsWithLastMessages
        .filter(conv => conv.last_message === null)
        .map(conv => conv.id);
      
      if (emptyConversationIds.length > 0) {
        console.log('🗑️ [useMessaging] Suppression de', emptyConversationIds.length, 'conversations vides');
        // Supprimer en arrière-plan sans bloquer
        supabase
          .from('conversations')
          .delete()
          .in('id', emptyConversationIds)
          .then(({ error }) => {
            if (error) {
              console.error('❌ [useMessaging] Erreur lors de la suppression des conversations vides:', error);
            } else {
              console.log('✅ [useMessaging] Conversations vides supprimées');
            }
          });
      }

      // Trier les conversations par date du dernier message (les plus récentes en haut)
      conversationsWithMessages.sort((a, b) => {
        const dateA = a.last_message?.created_at || a.updated_at || '';
        const dateB = b.last_message?.created_at || b.updated_at || '';
        return new Date(dateB).getTime() - new Date(dateA).getTime();
      });

      console.log('✅ [useMessaging] Conversations avec messages (filtrées et triées):', conversationsWithMessages.length, 'sur', conversationsWithLastMessages.length);
      setConversations(conversationsWithMessages);
    } catch (err) {
      console.error('❌ [useMessaging] Erreur lors du chargement des conversations:', err);
      setError(err instanceof Error ? err.message : 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }, []);

  // Charger les messages d'une conversation
  const loadMessages = useCallback(async (conversationId: string) => {
    setLoading(true);
    setError(null);
    
    try {
      const { data, error } = await supabase
        .from('conversation_messages')
        .select(`
          *,
          sender_profile:profiles!conversation_messages_sender_id_fkey(
            first_name,
            last_name
          )
        `)
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });

      if (error) {
        throw error;
      }

      const messagesWithNames = (data || []).map(msg => ({
        ...msg,
        sender_name: msg.sender_profile 
          ? `${msg.sender_profile.first_name} ${msg.sender_profile.last_name}`.trim()
          : 'Utilisateur'
      }));

      setMessages(messagesWithNames);
    } catch (err) {
      console.error('Erreur lors du chargement des messages:', err);
      setError(err instanceof Error ? err.message : 'Erreur inconnue');
    } finally {
      setLoading(false);
    }
  }, []);

  // Envoyer un message
  const sendMessage = useCallback(async (
    conversationId: string, 
    message: string, 
    senderId: string,
    extra?: MessageExtra
  ) => {
    setSending(true);
    setError(null);
    
    try {
      const { data: thread } = await supabase
        .from('conversations')
        .select('kind')
        .eq('id', conversationId)
        .maybeSingle();

      // Avant insertion : 1er message = seul déclencheur SMS/email Twilio côté client
      const { count: existingCount } = await supabase
        .from('conversation_messages')
        .select('id', { count: 'exact', head: true })
        .eq('conversation_id', conversationId);
      const isFirstMessage = (existingCount ?? 0) === 0;

      const { data, error } = await supabase
        .from('conversation_messages')
        .insert({
          conversation_id: conversationId,
          sender_id: senderId,
          message: message.trim(),
          message_type: extra?.message_type ?? 'text',
          ...(extra?.file_url ? { file_url: extra.file_url } : {}),
          ...(extra?.file_name ? { file_name: extra.file_name } : {}),
          ...(extra?.file_size ? { file_size: extra.file_size } : {}),
          ...(extra?.metadata ? { metadata: extra.metadata } : {}),
        } as never)
        .select('*')
        .single();

      if (error) {
        throw error;
      }

      let senderProfile: { first_name?: string | null; last_name?: string | null } | null = null;
      try {
        const { data: profile } = await supabase
          .from('profiles')
          .select('first_name, last_name')
          .eq('user_id', senderId)
          .maybeSingle();
        senderProfile = profile;
      } catch {
        /* profil optionnel */
      }

      // Ajouter le message à la liste locale
      const newMessage = {
        ...data,
        sender_profile: senderProfile,
        sender_name: senderProfile
          ? `${senderProfile.first_name || ''} ${senderProfile.last_name || ''}`.trim() || 'Vous'
          : 'Vous',
      };

      setMessages(prev => [...prev, newMessage]);
      // Texte tel qu'enregistré (coordonnées masquées par le serveur) : c'est lui qui part en notification.
      const sentText = String((data as { message?: string }).message ?? '').trim();

      // Mettre à jour la conversation
      await supabase
        .from('conversations')
        .update({ 
          updated_at: new Date().toISOString(),
          last_message: sentText
        })
        .eq('id', conversationId);

      // Push Expo à chaque message + email/SMS uniquement au 1er
      setTimeout(async () => {
        try {
          const { data: conversation } = await supabase
            .from('conversations')
            .select('host_id, guest_id, kind, property_id, vehicle_id, monthly_rental_listing_id, properties(title), vehicles(title), monthly_rental_listings(title)')
            .eq('id', conversationId)
            .single();
          if (!conversation) return;

          // Un message de l'hôte ou d'un co-hôte va au voyageur ; celui du voyageur va à l'hôte.
          const recipientId =
            senderId === conversation.guest_id ? conversation.host_id : conversation.guest_id;
          if (!recipientId || recipientId === senderId) return;

          const isAdminSupport = conversation.kind === AKWAHOME_SUPPORT_KIND;
          // Réponse du voyageur à l'équipe : toute l'équipe est prévenue par le serveur (support-message-notify).
          if (isAdminSupport && senderId === conversation.guest_id) return;
          const senderName = isAdminSupport
            ? AKWAHOME_SUPPORT_TITLE
            : senderProfile
              ? `${senderProfile.first_name || ''} ${senderProfile.last_name || ''}`.trim() || 'Utilisateur'
              : 'Utilisateur';
          const itemTitle = isAdminSupport
            ? 'votre compte AkwaHome'
            : (conversation as { properties?: { title?: string } | null }).properties?.title ||
              (conversation as { vehicles?: { title?: string } | null }).vehicles?.title ||
              (conversation as { monthly_rental_listings?: { title?: string } | null }).monthly_rental_listings?.title ||
              'votre annonce';
          const preview =
            sentText.length > 120 ? `${sentText.slice(0, 117)}…` : sentText;

          await sendPushToUser(
            recipientId,
            isAdminSupport ? AKWAHOME_SUPPORT_TITLE : 'Nouveau message',
            isAdminSupport ? preview : `${senderName} : ${preview}`,
            {
              type: PUSH_TYPE_MESSAGE,
              conversationId,
              propertyId: conversation.property_id,
              vehicleId: conversation.vehicle_id,
            },
          );
          log('✅ [useMessaging] Push message envoyée');

          if (!isFirstMessage) return;

          const { data: recipientProfile } = await supabase
            .from('profiles')
            .select('email, first_name, last_name')
            .eq('user_id', recipientId)
            .single();
          if (!recipientProfile?.email) return;

          await supabase.functions.invoke('send-email', {
            body: {
              type: 'new_message',
              to: recipientProfile.email,
              userId: recipientId,
              data: {
                recipientName: `${recipientProfile.first_name ?? ''} ${recipientProfile.last_name ?? ''}`.trim(),
                senderName,
                propertyTitle: itemTitle,
                message: sentText,
                conversationId,
                isAdminSupport,
              },
            },
          });
          log('✅ [useMessaging] Notification premier message (email/SMS) envoyée');
        } catch (notifErr) {
          logError('❌ [useMessaging] Notification message échouée:', notifErr);
        }
      }, 0);

      return newMessage;
    } catch (err) {
      console.error('Erreur lors de l\'envoi du message:', err);
      setError(err instanceof Error ? err.message : 'Erreur inconnue');
      throw err;
    } finally {
      setSending(false);
    }
  }, []);

  // Créer ou récupérer une conversation (comme sur le site web)
  const createOrGetConversation = useCallback(async (
    propertyId?: string,
    hostId?: string,
    guestId?: string,
    vehicleId?: string,
    title?: string,
    monthlyListingId?: string,
  ) => {
    try {
      if (!propertyId && !vehicleId && !monthlyListingId) {
        throw new Error('propertyId, vehicleId ou monthlyListingId requis');
      }

      if (!hostId || !guestId) {
        throw new Error('hostId et guestId requis');
      }

      let existingQuery = supabase
        .from('conversations')
        .select('id');
      
      if (propertyId) {
        existingQuery = existingQuery.eq('property_id', propertyId);
      } else if (vehicleId) {
        existingQuery = existingQuery.eq('vehicle_id', vehicleId);
      } else if (monthlyListingId) {
        existingQuery = existingQuery.eq('monthly_rental_listing_id', monthlyListingId);
      }
      
      const { data: existing, error: fetchError } = await existingQuery
        .or(`and(guest_id.eq.${guestId},host_id.eq.${hostId}),and(guest_id.eq.${hostId},host_id.eq.${guestId})`)
        .maybeSingle();

      if (fetchError) {
        throw fetchError;
      }

      if (existing) {
        console.log('✅ [useMessaging] Conversation existante trouvée:', existing.id);
        return existing.id;
      }

      const insertData: any = {
        guest_id: guestId,
        host_id: hostId,
        kind: 'listing',
      };
      
      if (propertyId) {
        insertData.property_id = propertyId;
      } else if (vehicleId) {
        insertData.vehicle_id = vehicleId;
      } else if (monthlyListingId) {
        insertData.monthly_rental_listing_id = monthlyListingId;
      }

      // Ne pas insérer title : la colonne peut être absente (migration non appliquée).
      // L’affichage utilise property / vehicle / monthly_rental_listing en fallback.

      console.log('🟡 [useMessaging] Création nouvelle conversation avec:', insertData);
      
      const { data: newConversation, error: createError } = await supabase
        .from('conversations')
        .insert(insertData)
        .select('id')
        .single();

      if (createError) {
        console.error('❌ [useMessaging] Erreur création conversation:', createError);
        throw createError;
      }

      // Mise à jour du titre désactivée (colonne title optionnelle)
      if (false && existing && title) {
        await supabase
          .from('conversations')
          .update({ title })
          .eq('id', existing.id);
      }

      console.log('✅ [useMessaging] Nouvelle conversation créée:', newConversation.id);
      return newConversation.id;
    } catch (err) {
      console.error('❌ [useMessaging] Erreur lors de la création/récupération de conversation:', err);
      setError(err instanceof Error ? err.message : 'Erreur inconnue');
      throw err;
    }
  }, []);

  // Marquer les messages comme lus
  const markMessagesAsRead = useCallback(async (conversationId: string, userId: string) => {
    try {
      // Utiliser la fonction SQL qui est SECURITY DEFINER et devrait contourner les problèmes RLS
      const { error: functionError } = await supabase.rpc('mark_messages_as_read', {
        conversation_uuid: conversationId,
        user_uuid: userId
      });

      if (functionError) {
        console.warn('⚠️ [useMessaging] Erreur avec la fonction SQL, essai avec UPDATE direct:', functionError);
        // Fallback: utiliser UPDATE direct avec une syntaxe différente
        const now = new Date().toISOString();
        const { data, error } = await supabase
          .from('conversation_messages')
          .update({ read_at: now })
          .eq('conversation_id', conversationId)
          .neq('sender_id', userId)
          .is('read_at', null)
          .select('id');

        if (error) {
          console.error('❌ [useMessaging] Erreur lors du marquage des messages comme lus (UPDATE):', error);
          throw error;
        }

        console.log('✅ [useMessaging] Messages marqués comme lus (UPDATE):', data?.length || 0, 'messages');
      } else {
        console.log('✅ [useMessaging] Messages marqués comme lus (fonction SQL) pour la conversation', conversationId);
        
        // Vérifier le nombre de messages non lus après le marquage pour confirmer
        const { data: verificationData } = await supabase
          .from('conversation_messages')
          .select('id')
          .eq('conversation_id', conversationId)
          .neq('sender_id', userId)
          .is('read_at', null);
        
        const remainingUnread = (verificationData || []).length;
        if (remainingUnread > 0) {
          console.warn(`⚠️ [useMessaging] Il reste ${remainingUnread} messages non lus après marquage`);
        }
      }
      
      // Mettre à jour localement le compteur non lus
      const now = new Date().toISOString();
      setConversations(prev => prev.map(c => {
        if (c.id !== conversationId) return c;
        return { ...c, unread_count: 0 };
      }));

      // Mettre à jour aussi les messages locaux si on est dans cette conversation
      setMessages(prev => prev.map(msg => {
        if (msg.conversation_id === conversationId && msg.sender_id !== userId && !msg.read_at) {
          return { ...msg, read_at: now };
        }
        return msg;
      }));
    } catch (err) {
      console.error('❌ [useMessaging] Erreur lors du marquage des messages comme lus:', err);
    }
  }, []);

  // Réinitialiser localement le compteur non lus (utile lors de la sélection)
  const clearUnreadForConversation = useCallback((conversationId: string) => {
    setConversations(prev => prev.map(c => c.id === conversationId ? { ...c, unread_count: 0 } : c));
  }, []);

  // Configuration du temps réel
  const setupRealtimeSubscription = useCallback((userId: string) => {
    console.log('🔔 Configuration du temps réel pour l\'utilisateur:', userId);
    
    const channel = supabase
      .channel('messaging-updates')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversation_messages'
        },
        async (payload) => {
          console.log('📨 Nouveau message reçu:', payload);
          const newMessage = payload.new as Message;
          
          // Vérifier si le message appartient à une conversation de l'utilisateur
          const isRelevantMessage = await checkIfMessageIsRelevant(newMessage, userId);
          if (!isRelevantMessage) return;
          
          // Ajouter le message à la liste locale uniquement si on affiche déjà cette conversation
          // (évite de mélanger deux fils ; au retour liste les messages sont vidés puis rechargés)
          setMessages(prev => {
            const exists = prev.some(msg => msg.id === newMessage.id);
            if (exists) return prev;
            if (
              prev.length > 0 &&
              prev.some((m) => m.conversation_id !== newMessage.conversation_id)
            ) {
              return prev;
            }
            const sp = (newMessage as Message & { sender_profile?: { first_name?: string; last_name?: string } })
              .sender_profile;
            const fromProfile =
              sp && `${sp.first_name ?? ''} ${sp.last_name ?? ''}`.trim();
            const enriched: Message = {
              ...newMessage,
              sender_name: newMessage.sender_name || fromProfile || 'Utilisateur',
            };
            return [...prev, enriched];
          });
          
          // Mettre à jour la conversation dans la liste
          setConversations(prev => prev.map(conv => {
            if (conv.id !== newMessage.conversation_id) return conv;
            const isFromSelf = newMessage.sender_id === userId;
            // Incrémenter non-lus uniquement si message reçu (pas envoyé par soi)
            const nextUnread = isFromSelf ? (conv.unread_count || 0) : (conv.unread_count || 0) + 1;
            return { ...conv, updated_at: new Date().toISOString(), unread_count: nextUnread };
          }));
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversations',
          filter: `or(guest_id.eq.${userId},host_id.eq.${userId})`
        },
        (payload) => {
          console.log('💬 Conversation mise à jour:', payload);
          const updatedConversation = payload.new as Conversation;
          
          setConversations(prev => 
            prev.map(conv => 
              conv.id === updatedConversation.id 
                ? { ...conv, ...updatedConversation }
                : conv
            )
          );
        }
      )
      .subscribe((status) => {
        console.log('📡 Statut de la souscription:', status);
      });

    return () => {
      console.log('🔌 Nettoyage de la souscription temps réel');
      supabase.removeChannel(channel);
    };
  }, []);

  // Vérifier si un message est pertinent pour l'utilisateur
  const checkIfMessageIsRelevant = async (message: Message, userId: string) => {
    try {
      const { data: conversation } = await supabase
        .from('conversations')
        .select('guest_id, host_id, property_id, kind')
        .eq('id', message.conversation_id)
        .single();
      
      if (!conversation) return false;
      if (conversation.guest_id === userId || conversation.host_id === userId) return true;
      // Co-hôte du logement (jamais pour les conversations du support).
      if (!conversation.property_id || conversation.kind === 'admin_support') return false;
      const { data: isCohost } = await (supabase as any).rpc('is_property_cohost', {
        p_property_id: conversation.property_id,
      });
      return isCohost === true;
    } catch (error) {
      console.error('Erreur lors de la vérification du message:', error);
      return false;
    }
  };

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  const createOrGetAdminSupportConversation = useCallback(
    async (adminId: string, userId: string): Promise<string> => {
      if (!adminId || !userId || adminId === userId) {
        throw new Error('Utilisateur invalide');
      }

      const { data: existingRows, error: fetchError } = await supabase
        .from('conversations')
        .select('id')
        .eq('kind', AKWAHOME_SUPPORT_KIND)
        .eq('guest_id', userId)
        .order('created_at', { ascending: true })
        .limit(1);

      if (fetchError) {
        console.error('[admin_support] fetch', fetchError);
        throw new Error(
          fetchError.message?.includes('kind')
            ? 'Migration messagerie support non appliquée (colonne kind).'
            : fetchError.message || 'Impossible de charger la conversation support.',
        );
      }
      if (existingRows?.[0]?.id) return existingRows[0].id;

      const { data: created, error: createError } = await supabase
        .from('conversations')
        .insert({
          kind: AKWAHOME_SUPPORT_KIND,
          host_id: adminId,
          guest_id: userId,
          property_id: null,
        })
        .select('id')
        .single();

      if (createError) {
        // Course : un autre admin a créé la conversation entre-temps
        if (createError.code === '23505') {
          const { data: retry } = await supabase
            .from('conversations')
            .select('id')
            .eq('kind', AKWAHOME_SUPPORT_KIND)
            .eq('guest_id', userId)
            .limit(1);
          if (retry?.[0]?.id) return retry[0].id;
        }
        console.error('[admin_support] create', createError);
        throw new Error(
          createError.message?.includes('property_id')
            ? 'Migration messagerie support non appliquée (property_id).'
            : createError.message || 'Impossible de créer la conversation support.',
        );
      }
      return created.id;
    },
    [],
  );

  return {
    conversations,
    messages,
    loading,
    sending,
    error,
    loadConversations,
    loadMessages,
    sendMessage,
    createOrGetConversation,
    createOrGetAdminSupportConversation,
    markMessagesAsRead,
    setupRealtimeSubscription,
    clearUnreadForConversation,
    clearMessages
  };
};
