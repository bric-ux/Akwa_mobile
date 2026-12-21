import React from 'react';
import { Text } from 'react-native';

/**
 * Libellé d'onglet du menu du bas : jamais tronqué en « … ». S'il ne tient pas dans la
 * pilule (menus à 6 onglets, petits téléphones), il rétrécit un peu pour tenir en entier.
 */
export function tabLabel(text: string) {
  return ({ color }: { focused: boolean; color: string }) => (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.75}
      allowFontScaling={false}
      style={{ color, fontSize: 11, fontWeight: '500', letterSpacing: -0.1, marginTop: 0, textAlign: 'center', maxWidth: '100%' }}
    >
      {text}
    </Text>
  );
}
