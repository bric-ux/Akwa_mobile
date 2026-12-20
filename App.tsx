import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/services/AuthContext';
import { CurrencyProvider } from './src/contexts/CurrencyContext';
import { LanguageProvider } from './src/contexts/LanguageContext';
import { SearchDatesProvider } from './src/contexts/SearchDatesContext';
import { NetworkProvider } from './src/contexts/NetworkContext';
import { FeatureFlagsProvider } from './src/contexts/FeatureFlagsContext';
import OfflineBanner from './src/components/OfflineBanner';
import AppNavigator from './src/navigation/AppNavigator';
import CurrencyDefaultFromCountry from './src/components/CurrencyDefaultFromCountry';
import ForceUpdateOverlay from './src/components/ForceUpdateOverlay';
import AnimatedSplash from './src/components/AnimatedSplash';

const queryClient = new QueryClient();
/** Délai minimum d’affichage du splash (évite un flash à peine visible). Réduit pour accélérer l’accès à l’app. */
const SPLASH_MIN_DURATION_MS = 400;

export default function App() {
  const [fontsLoaded] = useFonts({
    ...Ionicons.font,
  });

  if (!fontsLoaded) {
    return (
      <AnimatedSplash />
    );
  }

  return (
    <GestureHandlerRootView style={styles.gestureRoot}>
      <StatusBar style="dark" {...(Platform.OS === 'android' ? { translucent: true } : {})} />
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <LanguageProvider>
            <CurrencyProvider>
              <AuthProvider>
                <FeatureFlagsProvider>
                <SearchDatesProvider>
                  <NetworkProvider>
                    <AuthGate>
                      <View style={styles.appRoot}>
                        <AppNavigator />
                        <OfflineBanner />
                      </View>
                    </AuthGate>
                  </NetworkProvider>
                </SearchDatesProvider>
                </FeatureFlagsProvider>
              </AuthProvider>
            </CurrencyProvider>
          </LanguageProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { loading, updateRequired, updateTitle, updateMessage, updateIosUrl, updateAndroidUrl } = useAuth();
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setMinSplashElapsed(true), SPLASH_MIN_DURATION_MS);
    return () => clearTimeout(t);
  }, []);

  const showSplash = loading || !minSplashElapsed;
  if (showSplash) {
    return (
      <AnimatedSplash />
    );
  }
  return (
    <>
      <CurrencyDefaultFromCountry />
      <View
        style={styles.appRoot}
        pointerEvents={updateRequired ? 'none' : 'auto'}
        importantForAccessibility={updateRequired ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </View>
      {updateRequired ? (
        <ForceUpdateOverlay
          title={updateTitle}
          message={updateMessage}
          iosUrl={updateIosUrl}
          androidUrl={updateAndroidUrl}
        />
      ) : null}
    </>
  );
};

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  gestureRoot: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
});
