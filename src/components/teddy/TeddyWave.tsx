import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, Easing, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { TEDDY_WAVE_SHEET } from './teddyWaveSheet';

export type TeddyWaveHandle = {
  /** Rejoue le coucou (une fois). */
  play: () => void;
};

type Props = {
  /** Largeur affichée ; la hauteur suit le ratio des frames. */
  width: number;
  /** Lance le coucou une fois dès que l'image est chargée. */
  autoPlay?: boolean;
  /** Délai avant le coucou automatique (ms). */
  autoPlayDelayMs?: number;
  /** Image prête à l'écran. */
  onLoad?: () => void;
  style?: StyleProp<ViewStyle>;
};

const { source, cols, frames, fps, frameWidth, frameHeight } = TEDDY_WAVE_SHEET;
const rows = Math.ceil(frames / cols);

/**
 * Teddy (rendu 3D ElevenLabs) qui fait coucou : planche de frames détourées.
 * La lecture est pilotée côté natif (Animated + useNativeDriver) : aucune re-render React par image,
 * donc pas de saccade. Jouée une fois, puis figée sur la dernière image (même pose qu'au départ).
 */
const TeddyWave = forwardRef<TeddyWaveHandle, Props>(function TeddyWave(
  { width, autoPlay = true, autoPlayDelayMs = 0, onLoad, style },
  ref,
) {
  const height = Math.round((width * frameHeight) / frameWidth);
  const [progress] = useState(() => new Animated.Value(0));
  const loaded = useRef(false);

  // Interpolation « en escalier » : chaque intervalle [i, i+1[ correspond exactement à l'image i.
  const { translateX, translateY } = useMemo(() => {
    const input: number[] = [];
    const outX: number[] = [];
    const outY: number[] = [];
    for (let i = 0; i < frames; i++) {
      const x = -(i % cols) * width;
      const y = -Math.floor(i / cols) * height;
      input.push(i, i + 0.999);
      outX.push(x, x);
      outY.push(y, y);
    }
    return {
      translateX: progress.interpolate({ inputRange: input, outputRange: outX, extrapolate: 'clamp' }),
      translateY: progress.interpolate({ inputRange: input, outputRange: outY, extrapolate: 'clamp' }),
    };
  }, [progress, width, height]);

  const play = useCallback(() => {
    progress.stopAnimation();
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: frames - 1,
      duration: ((frames - 1) / fps) * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
  }, [progress]);

  useImperativeHandle(ref, () => ({ play }), [play]);

  const handleLoad = useCallback(() => {
    if (loaded.current) return;
    loaded.current = true;
    onLoad?.();
    if (autoPlay) setTimeout(play, autoPlayDelayMs);
  }, [autoPlay, autoPlayDelayMs, onLoad, play]);

  return (
    <View style={[{ width, height, overflow: 'hidden' }, style]} pointerEvents="none">
      <Animated.View
        style={{
          width: width * cols,
          height: height * rows,
          transform: [{ translateX }, { translateY }],
        }}
      >
        <Image
          source={source}
          onLoad={handleLoad}
          cachePolicy="memory-disk"
          contentFit="fill"
          style={{ width: width * cols, height: height * rows }}
        />
      </Animated.View>
    </View>
  );
});

export default TeddyWave;
