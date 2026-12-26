import React, { useEffect, useRef, useCallback } from 'react';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NavigationContainerRef } from '@react-navigation/native';
import { useAuth } from '../services/AuthContext';
import type { RootStackParamList } from '../types';
import {
  navigateFromPushData,
  getNotificationAgeMs,
} from '../services/pushNavigation';

type Props = {
  navigationRef: React.RefObject<NavigationContainerRef<RootStackParamList> | null>;
};

/**
 * App lancée depuis une notification touchée tard (reçue le matin, touchée l'après-midi) : on l'ouvre quand même.
 * Une notification déjà traitée (mémorisée sur le téléphone) n'est jamais rouverte au lancement depuis l'icône.
 */
const MAX_AGE_LAST_RESPONSE_MS = 3 * 24 * 3600_000;
const HANDLED_KEY = 'push_handled_ids_v1';

async function readHandled(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(HANDLED_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function rememberHandled(id: string): Promise<void> {
  try {
    const list = await readHandled();
    if (list.includes(id)) return;
    await AsyncStorage.setItem(HANDLED_KEY, JSON.stringify([...list, id].slice(-40)));
  } catch {
    /* mémoire optionnelle */
  }
}

/**
 * Au tap sur une push : ouvre l’écran adapté (messages, détail résa logement ou véhicule).
 * Nécessite que les envois incluent `data` (type + ids) via sendPushToUser.
 */
export function PushNotificationNavigationHandler({ navigationRef }: Props) {
  const { user } = useAuth();
  const handledIds = useRef(new Set<string>());

  const tryHandle = useCallback(
    (response: Notifications.NotificationResponse, options?: { allowStale?: boolean }, attempt = 0) => {
      if (!user?.id) return;

      const id = response.notification.request.identifier;
      if (handledIds.current.has(id)) return;

      if (!options?.allowStale) {
        const d = response.notification.date;
        if (d != null && Number.isFinite(d)) {
          const age = getNotificationAgeMs(response.notification);
          if (age > MAX_AGE_LAST_RESPONSE_MS) return;
        }
      }

      const raw = response.notification.request.content.data;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;

      const nav = navigationRef.current;
      if (!nav?.isReady()) {
        // App ouverte depuis la notification : la navigation n'est pas encore prête, on réessaie (≈ 6 s max).
        if (attempt < 24) setTimeout(() => tryHandle(response, options, attempt + 1), 250);
        return;
      }

      navigateFromPushData(nav, raw as Record<string, unknown>);
      handledIds.current.add(id);
      void rememberHandled(id);
    },
    [navigationRef, user?.id]
  );

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      tryHandle(response, { allowStale: true });
    });
    return () => sub.remove();
  }, [tryHandle]);

  // Ouverture depuis une notif puis connexion, ou cold start : tenter la dernière réponse une fois l’utilisateur connu
  useEffect(() => {
    if (!user?.id) return;

    let cancelled = false;
    const run = async () => {
      await new Promise((r) => setTimeout(r, 500));
      if (cancelled) return;
      const last = await Notifications.getLastNotificationResponseAsync();
      if (cancelled || !last) return;
      const handled = await readHandled();
      if (cancelled || handled.includes(last.notification.request.identifier)) return;
      tryHandle(last, { allowStale: false });
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [user?.id, tryHandle]);

  return null;
}
