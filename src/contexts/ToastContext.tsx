import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Animated, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { runAfterInteractions } from '../utils/runAfterInteractions';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../services/AuthContext';

type ToastType = 'success' | 'error' | 'info' | 'teddy';

type ToastState = {
  message: string;
  type: ToastType;
};

type ToastContextValue = {
  showToast: (message: string, type?: ToastType) => void;
};

const teddyAsset = require('../../assets/teddy/teddy-avatar.png');

const ToastContext = createContext<ToastContextValue | null>(null);

function TeddyAuthMoments() {
  const { user, loading } = useAuth();
  const { showToast } = useToast();
  const primed = useRef(false);
  const prevUserId = useRef<string | null>(null);

  const welcomeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (loading) return;

    const nextId = user?.id ?? null;
    if (!primed.current) {
      primed.current = true;
      prevUserId.current = nextId;
      return;
    }

    const prevId = prevUserId.current;
    prevUserId.current = nextId;
    if (prevId === nextId) return;

    if (!prevId && nextId) {
      // Attendre que l'écran de connexion soit fermé : le bandeau s'affiche sur l'app, pas avant.
      // Pas d'annulation au rendu suivant : le profil qui se recharge ne doit pas faire sauter le bandeau.
      runAfterInteractions(() => {
        if (welcomeTimer.current) clearTimeout(welcomeTimer.current);
        welcomeTimer.current = setTimeout(() => showToast('Bonne arrivée !', 'teddy'), 1200);
      });
      return;
    }
    if (prevId && !nextId) {
      showToast('À bientôt !', 'teddy');
    }
  }, [loading, user, showToast]);

  return null;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastState | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.92)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hideToast = useCallback(
    (duration = 240) => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      Animated.timing(opacity, { toValue: 0, duration, useNativeDriver: true }).start(({ finished }) => {
        if (finished) setToast(null);
      });
    },
    [opacity],
  );

  const showToast = useCallback(
    (message: string, type: ToastType = 'info') => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      setToast({ message, type });
      opacity.setValue(0);
      scale.setValue(type === 'teddy' ? 0.86 : 1);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
        type === 'teddy'
          ? Animated.spring(scale, {
              toValue: 1,
              friction: 6,
              tension: 120,
              useNativeDriver: true,
            })
          : Animated.timing(scale, { toValue: 1, duration: 180, useNativeDriver: true }),
      ]).start();
      hideTimer.current = setTimeout(() => hideToast(), type === 'teddy' ? 3400 : 2800);
    },
    [opacity, scale, hideToast],
  );

  const value = useMemo(() => ({ showToast }), [showToast]);
  const isTeddy = toast?.type === 'teddy';
  const bg =
    toast?.type === 'success'
      ? '#0B3A2E'
      : toast?.type === 'error'
        ? '#b91c1c'
        : toast?.type === 'teddy'
          ? '#fff'
          : '#1f2937';

  return (
    <ToastContext.Provider value={value}>
      {children}
      <TeddyAuthMoments />
      {toast ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.wrap,
            isTeddy && styles.wrapTeddy,
            {
              bottom: insets.bottom + 72,
              opacity,
              transform: [{ scale }],
              backgroundColor: bg,
            },
          ]}
        >
          <View style={styles.row} pointerEvents="box-none">
            {isTeddy ? <Image source={teddyAsset} style={styles.teddyFace} /> : null}
            <Text style={isTeddy ? styles.teddyText : styles.text}>{toast.message}</Text>
            <TouchableOpacity
              onPress={() => hideToast(120)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Fermer"
            >
              <Ionicons name="close" size={20} color={isTeddy ? '#64748b' : '#fff'} />
            </TouchableOpacity>
          </View>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 8,
    maxWidth: 380,
    alignSelf: 'center',
  },
  wrapTeddy: {
    borderWidth: 1,
    borderColor: '#bbf7d0',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  text: {
    flex: 1,
    color: '#fff',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  teddyFace: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: '#86efac',
    backgroundColor: '#ecfdf5',
  },
  teddyText: {
    flex: 1,
    color: '#14532d',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
});
