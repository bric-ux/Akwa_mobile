import React, { useEffect, useRef } from 'react';
import {
  Animated,
  BackHandler,
  Image,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../contexts/LanguageContext';

type Props = {
  title?: string;
  message?: string;
  iosUrl?: string;
  androidUrl?: string;
};

/**
 * Mise à jour obligatoire : fenêtre posée au-dessus de l'app, sans fermeture possible.
 * Vue absolue plutôt que Modal : iOS refuse d'afficher deux Modal à la fois.
 */
export default function ForceUpdateOverlay({ title, message, iosUrl, androidUrl }: Props) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const url = Platform.OS === 'ios' ? iosUrl : androidUrl;
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(progress, { toValue: 1, useNativeDriver: true, damping: 20, stiffness: 180 }).start();
    // Android : le bouton retour ne ferme pas la fenêtre.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [progress]);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [320, 0] });

  return (
    <View style={styles.root} accessibilityViewIsModal>
      {Platform.OS === 'ios' ? <BlurView intensity={18} tint="dark" style={StyleSheet.absoluteFill} /> : null}
      <View style={styles.dim} />
      <Animated.View
        style={[styles.card, { marginBottom: Math.max(insets.bottom, 16), transform: [{ translateY }] }]}
      >
        <Image source={require('../../assets/icon.png')} style={styles.icon} resizeMode="cover" />
        <Text style={styles.title} accessibilityRole="header">
          {title || t('update.title')}
        </Text>
        <Text style={styles.message}>{message || t('update.message')}</Text>
        <TouchableOpacity
          style={[styles.button, !url && styles.buttonDisabled]}
          disabled={!url}
          onPress={() => url && Linking.openURL(url).catch(() => {})}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>{t('update.button')}</Text>
        </TouchableOpacity>
        {url ? null : <Text style={styles.note}>{t('update.noLink')}</Text>}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    zIndex: 10000,
    elevation: 24,
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
  },
  dim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.45)' },
  card: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 24,
  },
  icon: { width: 72, height: 72, borderRadius: 18, borderWidth: 1, borderColor: '#eef0f2' },
  title: { marginTop: 18, fontSize: 22, fontWeight: '700', color: '#0f172a', textAlign: 'center' },
  message: { marginTop: 8, fontSize: 15, lineHeight: 22, color: '#64748b', textAlign: 'center' },
  button: {
    marginTop: 24,
    width: '100%',
    paddingVertical: 16,
    borderRadius: 14,
    backgroundColor: '#e67e22',
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  note: { marginTop: 10, fontSize: 12, color: '#64748b', textAlign: 'center' },
});
