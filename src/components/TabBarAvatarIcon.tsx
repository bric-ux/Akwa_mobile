import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useUserProfile } from '../hooks/useUserProfile';

/** Onglet « Mon compte » : miniature de la photo de profil, sinon l'icône personne. */
export const TabBarAvatarIcon: React.FC<{ focused: boolean; color: string; size: number }> = ({ focused, color, size }) => {
  const { profile } = useUserProfile();
  const [failed, setFailed] = useState(false);
  const uri = profile?.avatar_url;

  if (!uri || failed) {
    return <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={color} />;
  }
  return (
    <View style={[styles.ring, { borderColor: focused ? color : 'transparent' }]}>
      <Image source={{ uri }} style={styles.img} onError={() => setFailed(true)} />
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
