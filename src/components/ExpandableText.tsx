import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../contexts/LanguageContext';

/** Lignes visibles quand le texte est replié. */
const COLLAPSED_LINES = 6;
/** On ne replie pas pour une ou deux lignes de plus. */
const MIN_HIDDEN_LINES = 2;

interface ExpandableTextProps {
  text: string;
  style: StyleProp<TextStyle>;
  /** Hauteur de ligne du style (sert à compter les lignes). */
  lineHeight: number;
}

/** Texte long replié avec « Voir plus » / « Réduire » ; un texte court s'affiche sans bouton. */
const ExpandableText: React.FC<ExpandableTextProps> = ({ text, style, lineHeight }) => {
  const { t } = useLanguage();
  const { fontScale } = useWindowDimensions();
  // null : pas encore mesuré, texte affiché replié en attendant.
  const [isLong, setIsLong] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const line = lineHeight * fontScale;

  return (
    <View>
      <Text style={style} numberOfLines={open || isLong === false ? undefined : COLLAPSED_LINES}>
        {text}
      </Text>
      {/* Copie invisible, hors du flux, pour connaître la vraie hauteur : dans un cadre à hauteur
          limitée, iOS et Android mesurent le texte déjà coupé et il semble toujours court. */}
      {isLong === null ? (
        <Text
          style={[style, styles.measure]}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={(e) =>
            setIsLong(e.nativeEvent.layout.height > line * (COLLAPSED_LINES + MIN_HIDDEN_LINES + 0.5))
          }
        >
          {text}
        </Text>
      ) : null}
      {isLong ? (
        <TouchableOpacity
          style={styles.button}
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
        >
          <Text style={styles.buttonText}>{t(open ? 'common.seeLess' : 'common.seeMore')}</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#1e293b" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  measure: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
  button: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 44, marginTop: 4 },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#1e293b', textDecorationLine: 'underline' },
});

export default ExpandableText;
