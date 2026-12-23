import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Message } from '../types';
import AppVideo from './AppVideo';
import MessageListingCard from './messaging/MessageListingCard';

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  showAvatar?: boolean;
  onPress?: () => void;
  /** Message d'un autre membre de l'équipe (hôte / co-hôte) : à droite, en gris. */
  isTeam?: boolean;
  /** Petite mention au-dessus du texte (ex. « Awa · co-hôte »). */
  label?: string;
}

const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  isOwn,
  showAvatar = false,
  onPress,
  isTeam = false,
  label,
}) => {
  const light = isOwn || isTeam;
  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    // Fuseau de l'appareil (pas Abidjan/UTC figé) : l’instant ISO de la BDD est correct, l’affichage suit la position locale
    return date.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const meta = (message.metadata || {}) as Record<string, unknown>;
  const listingId = message.message_type === 'listing' && typeof meta.property_id === 'string' ? (meta.property_id as string) : null;

  const renderMessageContent = () => {
    if (listingId) {
      return <MessageListingCard propertyId={listingId} note={typeof meta.note === 'string' ? (meta.note as string) : null} />;
    }
    if (message.message_type === 'video' && message.file_url) {
      return <AppVideo source={{ uri: message.file_url }} style={styles.messageVideo} nativeControls contentFit="cover" />;
    }
    if (message.message_type === 'image' && message.file_url) {
      return (
        <TouchableOpacity onPress={onPress} activeOpacity={0.8}>
          <Image
            source={{ uri: message.file_url }}
            style={styles.messageImage}
            resizeMode="cover"
          />
        </TouchableOpacity>
      );
    }

    if (message.message_type === 'file' && message.file_url) {
      return (
        <TouchableOpacity style={styles.fileContainer} onPress={onPress}>
          <View style={styles.fileIcon}>
            <Ionicons name="document" size={20} color="#007AFF" />
          </View>
          <View style={styles.fileInfo}>
            <Text style={styles.fileName} numberOfLines={1}>
              {message.file_name || 'Fichier'}
            </Text>
            {message.file_size && (
              <Text style={styles.fileSize}>
                {(message.file_size / 1024).toFixed(1)} KB
              </Text>
            )}
          </View>
          <Ionicons name="download" size={16} color="#007AFF" />
        </TouchableOpacity>
      );
    }

    return (
      <Text style={[
        styles.messageText,
        light ? styles.ownMessageText : styles.otherMessageText
      ]}>
        {String(message.message ?? '')}
      </Text>
    );
  };

  // Message de la plateforme (rappel de sécurité) : centré, pas une bulle.
  if (message.message_type === 'system') {
    return (
      <View style={styles.systemWrap}>
        <View style={styles.systemBox}>
          <Ionicons name="shield-checkmark-outline" size={16} color="#8a5a00" style={{ marginTop: 1 }} />
          <Text style={styles.systemText}>{String(message.message ?? '')}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[
      styles.messageContainer,
      light ? styles.ownMessage : styles.otherMessage
    ]}>
      {!isOwn && showAvatar && (
        <View style={styles.avatarContainer}>
          <View style={styles.avatar}>
            <Ionicons name="person" size={16} color="#666" />
          </View>
        </View>
      )}
      
      <View style={[
        styles.messageBubble,
        isOwn ? styles.ownBubble : isTeam ? styles.teamBubble : styles.otherBubble
      ]}>
        {label ? (
          <Text style={[styles.label, light ? styles.labelLight : styles.labelDark]}>{label}</Text>
        ) : null}
        {renderMessageContent()}
        
        <View style={styles.messageFooter}>
          <Text style={[
            styles.messageTime,
            light ? styles.ownMessageTime : styles.otherMessageTime
          ]}>
            {formatTime(message.created_at)}
          </Text>
          
          {isOwn && (
            <View style={styles.messageStatus}>
              {message.read_at ? (
                <Ionicons 
                  name="checkmark-done" 
                  size={14} 
                  color="#0A84FF" 
                />
              ) : (
                <Ionicons 
                  name="checkmark" 
                  size={12} 
                  color="#ccc" 
                />
              )}
            </View>
          )}
        </View>
      </View>
      
      {isOwn && showAvatar && (
        <View style={styles.avatarContainer}>
          <View style={styles.avatar}>
            <Ionicons name="person" size={16} color="#666" />
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  systemWrap: { alignItems: 'center', marginVertical: 8, paddingHorizontal: 16 },
  systemBox: {
    flexDirection: 'row', gap: 8, maxWidth: 420, borderRadius: 12, borderWidth: 1,
    borderColor: '#f3d48a', backgroundColor: '#fff8e6', paddingHorizontal: 12, paddingVertical: 10,
  },
  systemText: { flex: 1, fontSize: 13, lineHeight: 19, color: '#6b4500' },
  messageVideo: { width: 220, height: 300, borderRadius: 12, backgroundColor: '#000' },
  messageContainer: {
    flexDirection: 'row',
    marginVertical: 2,
    paddingHorizontal: 16,
  },
  ownMessage: {
    justifyContent: 'flex-end',
  },
  otherMessage: {
    justifyContent: 'flex-start',
  },
  avatarContainer: {
    marginHorizontal: 8,
    justifyContent: 'flex-end',
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f0f0f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  messageBubble: {
    maxWidth: '75%',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
  },
  ownBubble: {
    backgroundColor: '#007AFF',
    borderBottomRightRadius: 4,
  },
  teamBubble: {
    backgroundColor: '#64748b',
    borderBottomRightRadius: 4,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
  },
  labelLight: {
    color: 'rgba(255, 255, 255, 0.75)',
  },
  labelDark: {
    color: '#64748b',
  },
  otherBubble: {
    backgroundColor: '#f0f0f0',
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 16,
    lineHeight: 20,
  },
  ownMessageText: {
    color: '#fff',
  },
  otherMessageText: {
    color: '#000',
  },
  messageImage: {
    width: 200,
    height: 150,
    borderRadius: 12,
    marginVertical: 4,
  },
  fileContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    padding: 8,
    borderRadius: 8,
    marginVertical: 4,
  },
  fileIcon: {
    marginRight: 8,
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    fontSize: 14,
    fontWeight: '500',
    color: '#fff',
  },
  fileSize: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.7)',
    marginTop: 2,
  },
  messageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  messageTime: {
    fontSize: 11,
    marginRight: 4,
  },
  ownMessageTime: {
    color: 'rgba(255, 255, 255, 0.7)',
  },
  otherMessageTime: {
    color: '#666',
  },
  messageStatus: {
    marginLeft: 4,
  },
});

export default MessageBubble;

