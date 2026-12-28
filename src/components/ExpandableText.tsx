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
  // null : pas encore mesuré. Le texte est alors rendu en entier dans un cadre limité, sans saut à l'écran.
  const [isLong, setIsLong] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const line = lineHeight * fontScale;

  return (
    <View>
      <View style={isLong === null ? { maxHeight: line * (COLLAPSED_LINES + MIN_HIDDEN_LINES), overflow: 'hidden' } : undefined}>
        <Text
          style={[style, styles.text]}
          numberOfLines={isLong && !open ? COLLAPSED_LINES : undefined}
          onLayout={
            isLong === null
              ? (e) => setIsLong(e.nativeEvent.layout.height > line * (COLLAPSED_LINES + MIN_HIDDEN_LINES + 0.5))
              : undefined
          }
        >
          {text}
        </Text>
      </View>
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
  text: { flexShrink: 0 },
  button: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 44, marginTop: 4 },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#1e293b', textDecorationLine: 'underline' },
});

export default ExpandableText;
