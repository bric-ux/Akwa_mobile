import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useUserProfile } from '../hooks/useUserProfile';
import { useAuth } from '../services/AuthContext';
import { getOptimizedSupabaseImageUrl } from '../utils/media';

/** Dernière photo connue : affichée dès le lancement, avant que le profil soit rechargé. */
const LAST_AVATAR_KEY = 'tab_avatar_url_v1';

/** Petite version pour l'onglet ; grande version préchargée pour l'écran Profil. */
const tabUrl = (u: string) => getOptimizedSupabaseImageUrl(u, { width: 72, height: 72, quality: 80 });
const profileUrl = (u: string) => getOptimizedSupabaseImageUrl(u, { width: 240, height: 240, quality: 80 });

/** Onglet « Mon compte » : miniature de la photo de profil, sinon l'icône personne. */
export const TabBarAvatarIcon: React.FC<{ focused: boolean; color: string; size: number }> = ({ focused, color, size }) => {
  const { user, loading: authLoading } = useAuth();
  const { profile } = useUserProfile();
  const [failed, setFailed] = useState(false);
  const [lastKnown, setLastKnown] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(LAST_AVATAR_KEY)
      .then((v) => setLastKnown(v))
      .catch(() => {});
  }, []);

  const fresh = profile?.avatar_url || null;
  useEffect(() => {
    if (!fresh) return;
    setFailed(false);
    setLastKnown(fresh);
    AsyncStorage.setItem(LAST_AVATAR_KEY, fresh).catch(() => {});
    ExpoImage.prefetch([tabUrl(fresh), profileUrl(fresh)], 'memory-disk').catch(() => {});
  }, [fresh]);

  useEffect(() => {
    // Déconnexion (session chargée, plus d'utilisateur) : on oublie la photo.
    if (!authLoading && !user) {
      setLastKnown(null);
      AsyncStorage.removeItem(LAST_AVATAR_KEY).catch(() => {});
    }
  }, [user, authLoading]);

  // Au lancement, la session se recharge : on montre déjà la dernière photo connue.
  const uri = user || authLoading ? fresh || lastKnown : null;

  if (!uri || failed) {
    return <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={color} />;
  }
  return (
    <View style={[styles.ring, { borderColor: focused ? color : 'transparent' }]}>
      <ExpoImage
        source={{ uri: tabUrl(uri) }}
        style={styles.img}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={0}
        onError={() => setFailed(true)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  ring: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  img: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#e2e8f0',
  },
});
