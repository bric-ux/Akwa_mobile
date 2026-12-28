import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useLanguage } from '../contexts/LanguageContext';
import { safeGoBack } from '../utils/navigation';

/** Bouton retour d'un écran d'onglet quand il est ouvert par-dessus les onglets (sans menu du bas). */
const ScreenBackButton: React.FC = () => {
  const navigation = useNavigation();
  const { t } = useLanguage();
  return (
    <TouchableOpacity
      style={styles.button}
      onPress={() => safeGoBack(navigation as any)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={t('common.back')}
    >
      <Ionicons name="arrow-back" size={24} color="#0f172a" />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    alignSelf: 'flex-start',
    width: 44,
    height: 44,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default ScreenBackButton;
