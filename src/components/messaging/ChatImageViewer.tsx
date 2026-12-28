import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  FlatList,
  Image,
  Modal,
  PanResponder,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width: W, height: H } = Dimensions.get('window');
const MAX_SCALE = 4;
const DOUBLE_TAP_MS = 260;

const dist = (t: { pageX: number; pageY: number }[]) =>
  Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);

/** Photo zoomable : pincer pour zoomer, glisser pour se déplacer, double-tap pour zoomer / revenir. */
function ZoomableImage({ uri, onZoomChange }: { uri: string; onZoomChange: (zoomed: boolean) => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const cur = useRef({ s: 1, x: 0, y: 0 });
  const start = useRef({ s: 1, x: 0, y: 0, d: 0, px: 0, py: 0 });
  const lastTap = useRef(0);

  const apply = (s: number, x: number, y: number, animate = false) => {
    const maxX = ((s - 1) * W) / 2;
    const maxY = ((s - 1) * H) / 2;
    const cx = Math.max(-maxX, Math.min(maxX, x));
    const cy = Math.max(-maxY, Math.min(maxY, y));
    cur.current = { s, x: cx, y: cy };
    if (animate) {
      Animated.parallel([
        Animated.spring(scale, { toValue: s, useNativeDriver: true, friction: 7 }),
        Animated.spring(tx, { toValue: cx, useNativeDriver: true, friction: 7 }),
        Animated.spring(ty, { toValue: cy, useNativeDriver: true, friction: 7 }),
      ]).start();
    } else {
      scale.setValue(s);
      tx.setValue(cx);
      ty.setValue(cy);
    }
    onZoomChange(s > 1.01);
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        // Deux doigts : toujours pour nous (zoom). Un doigt : seulement si zoomé et que le doigt bouge
        // (un simple toucher reste au double-tap ; sans zoom, la liste passe à la photo suivante).
        onStartShouldSetPanResponderCapture: (e) => e.nativeEvent.touches.length >= 2,
        onMoveShouldSetPanResponderCapture: (e, g) =>
          e.nativeEvent.touches.length >= 2 || (cur.current.s > 1.01 && Math.abs(g.dx) + Math.abs(g.dy) > 4),
        onPanResponderGrant: (e) => {
          const t = e.nativeEvent.touches as unknown as { pageX: number; pageY: number }[];
          start.current = { ...cur.current, d: t.length >= 2 ? dist(t) : 0, px: t[0]?.pageX ?? 0, py: t[0]?.pageY ?? 0 };
        },
        onPanResponderMove: (e) => {
          const t = e.nativeEvent.touches as unknown as { pageX: number; pageY: number }[];
          if (t.length >= 2) {
            if (!start.current.d) start.current = { ...cur.current, d: dist(t), px: t[0].pageX, py: t[0].pageY };
            const s = Math.max(0.8, Math.min(MAX_SCALE, (start.current.s * dist(t)) / start.current.d));
            apply(s, cur.current.x, cur.current.y);
          } else if (t.length === 1 && cur.current.s > 1.01) {
            apply(cur.current.s, start.current.x + (t[0].pageX - start.current.px), start.current.y + (t[0].pageY - start.current.py));
          }
        },
        onPanResponderRelease: () => {
          if (cur.current.s < 1.05) apply(1, 0, 0, true);
          start.current.d = 0;
        },
        onPanResponderTerminationRequest: () => false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const onTap = () => {
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (cur.current.s > 1.01) apply(1, 0, 0, true);
      else apply(2.5, 0, 0, true);
    } else {
      lastTap.current = now;
    }
  };

  return (
    <View style={styles.page} {...responder.panHandlers}>
      <TouchableOpacity activeOpacity={1} onPress={onTap} style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: tx }, { translateY: ty }, { scale }] }]}>
          <Image source={{ uri }} style={styles.image} resizeMode="contain" />
        </Animated.View>
      </TouchableOpacity>
    </View>
  );
}

/** Visionneuse plein écran des photos d'une conversation. */
export default function ChatImageViewer({ images, index, onClose }: {
  images: { id: string; uri: string }[];
  index: number | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState(index ?? 0);
  const [zoomed, setZoomed] = useState(false);
  const list = useRef<FlatList>(null);

  useEffect(() => {
    if (index !== null) {
      setCurrent(index);
      setZoomed(false);
    }
  }, [index]);

  return (
    <Modal visible={index !== null} transparent={false} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={styles.root}>
        {index !== null ? (
          <FlatList
            ref={list}
            data={images}
            keyExtractor={(i) => i.id}
            horizontal
            pagingEnabled
            scrollEnabled={!zoomed}
            initialScrollIndex={index}
            getItemLayout={(_, i) => ({ length: W, offset: W * i, index: i })}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => setCurrent(Math.round(e.nativeEvent.contentOffset.x / W))}
            renderItem={({ item }) => <ZoomableImage uri={item.uri} onZoomChange={setZoomed} />}
          />
        ) : null}
        <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
          {images.length > 1 ? (
            <View style={styles.counterPill}>
              <Text style={styles.counter}>{`${current + 1} / ${images.length}`}</Text>
            </View>
          ) : (
            <View />
          )}
          <TouchableOpacity onPress={onClose} style={styles.close} hitSlop={12} accessibilityLabel="Fermer">
            <Ionicons name="close" size={26} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  page: { width: W, height: H, overflow: 'hidden' },
  image: { width: W, height: H },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  // Fond sombre + liseré clair : lisible sur une photo blanche comme sur le fond noir.
  counterPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.65)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' },
  counter: { color: '#fff', fontSize: 15, fontWeight: '600' },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.65)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)', alignItems: 'center', justifyContent: 'center' },
});
