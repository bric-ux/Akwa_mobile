import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from '../types';
import { useAuth } from '../services/AuthContext';
import { closeSeasonalPopup, isNewYearCampaign, useSeasonalCampaign } from '../services/seasonalPopup';

/**
 * Surprise du Nouvel An, ouverte au tap sur la notification (type « new_year », edge function seasonal-push).
 * 2026 devient 2027 sous un feu d'artifice, on choisit une carte, elle dévoile une envie pour l'année.
 * Une seule fois par campagne et par téléphone.
 * Chaque couronne du feu d'artifice est une vue fixe qu'on agrandit : une seule animation par couronne,
 * fluide sur les petits téléphones. « Réduire les animations » : on arrive directement aux cartes.
 */

const ORANGE = '#FF7A1A';
const CREAM = '#FBF8F3';
const INK = '#24170B';
const NIGHT = '#150F1C';
const COLORS = [ORANGE, '#FFD9A8', CREAM, '#5FB05A'];
const seenKey = (c: string) => `seasonal_seen_${c}`;

const WISHES = [
  {
    name: 'Assinie',
    photo: require('../../assets/newyear/assinie.jpg'),
    wish: 'On vous souhaite des matins face à l’océan, et rien de prévu avant midi.',
    cta: 'Voir les logements à Assinie',
    share: 'Et si on partait à Assinie ?',
    city: 'Assinie',
  },
  {
    name: 'Abidjan',
    photo: require('../../assets/newyear/abidjan.jpg'),
    wish: 'On vous souhaite des soirées qui s’allongent et une ville qui brille pour vous.',
    cta: 'Voir les logements à Abidjan',
    share: 'Et si on partait à Abidjan ?',
    city: 'Abidjan',
  },
  {
    name: 'La route',
    photo: require('../../assets/newyear/route.jpg'),
    wish: 'On vous souhaite de partir quand vous voulez, et de vous arrêter où c’est beau.',
    cta: 'Voir les voitures à louer',
    share: 'Et si on prenait la route ?',
    city: null,
  },
  {
    name: 'Yamoussoukro',
    photo: require('../../assets/newyear/yamoussoukro.jpg'),
    wish: 'On vous souhaite de prendre la route, et de voir les choses en grand.',
    cta: 'Voir les logements à Yamoussoukro',
    share: 'Et si on partait à Yamoussoukro ?',
    city: 'Yamoussoukro',
  },
];

/** x, y : position en fraction de l'écran ; r : rayon en « em » ; c : couleur ; t : départ en ms. */
const BURSTS = [
  { x: 0.5, y: 0.16, r: 11, c: 0, t: 0 },
  { x: 0.2, y: 0.13, r: 8.5, c: 1, t: 330 },
  { x: 0.81, y: 0.18, r: 9, c: 3, t: 660 },
  { x: 0.34, y: 0.1, r: 9, c: 2, t: 1050 },
  { x: 0.7, y: 0.12, r: 9.5, c: 0, t: 1400 },
  { x: 0.5, y: 0.15, r: 11.5, c: 1, t: 1800 },
  { x: 0.15, y: 0.2, r: 8, c: 3, t: 2150 },
];
const RINGS = [
  { n: 22, k: 1, o: 0 },
  { n: 14, k: 0.64, o: 1 },
];

const ND = { useNativeDriver: true } as const;
const to = (v: Animated.Value, toValue: number, duration: number, delay = 0, easing = Easing.out(Easing.cubic)) =>
  Animated.timing(v, { toValue, duration, delay, easing, ...ND });
const mix = (v: Animated.Value, a: number, b: number) => v.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
const deg = (v: Animated.Value, a: string, b: string) => v.interpolate({ inputRange: [0, 1], outputRange: [a, b] });

type Props = { navigationRef: NavigationContainerRef<RootStackParamList> };

const NewYearPopup: React.FC<Props> = ({ navigationRef }) => {
  const current = useSeasonalCampaign();
  const campaign = isNewYearCampaign(current) ? current : null;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!campaign) {
      setVisible(false);
      return;
    }
    let alive = true;
    AsyncStorage.getItem(seenKey(campaign))
      .then((v) => {
        if (!alive) return;
        if (v) closeSeasonalPopup();
        else setVisible(true);
      })
      .catch(() => alive && setVisible(true));
    return () => {
      alive = false;
    };
  }, [campaign]);

  const close = () => {
    if (campaign) AsyncStorage.setItem(seenKey(campaign), new Date().toISOString()).catch(() => {});
    setVisible(false);
    closeSeasonalPopup();
  };
  const open = (city: string | null) => {
    close();
    if (!navigationRef.isReady()) return;
    if (city) navigationRef.navigate('Search', { destination: city, initialRentalType: 'short_term', autoSearch: true });
    else navigationRef.navigate('Vehicles');
  };

  if (!visible) return null;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <Scene onClose={close} onOpen={open} />
    </Modal>
  );
};

const Burst: React.FC<{ v: Animated.Value; size: number; color: number; left: number; top: number; em: number }> = React.memo(
  ({ v, size, color, left, top, em }) => (
    <View pointerEvents="none" style={{ position: 'absolute', left, top, width: 0, height: 0 }}>
      <Animated.Image
        source={require('../../assets/newyear/glow.png')}
        style={{
          position: 'absolute',
          left: -size,
          top: -size,
          width: size * 2,
          height: size * 2,
          opacity: v.interpolate({ inputRange: [0, 0.08, 0.6, 1], outputRange: [0, 0.85, 0, 0] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.15, 1.1, 1.1] }) }],
        }}
      />
      {RINGS.map((ring, ri) => {
        const R = size * ring.k;
        const len = em * 1.3;
        return (
          <Animated.View
            key={`r${ri}`}
            style={{
              position: 'absolute',
              left: -R,
              top: -R,
              width: R * 2,
              height: R * 2,
              opacity: v.interpolate({ inputRange: [0, 0.05, 0.55, 1], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateY: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0, em * 1.6] }) },
                { scale: v.interpolate({ inputRange: [0, 0.15, 0.4, 1], outputRange: [0.05, 0.62, 0.88, 1] }) },
              ],
            }}
          >
            {Array.from({ length: ring.n }, (_, i) => {
              const a = (i / ring.n) * Math.PI * 2 + ri * 0.15;
              const d = R - len / 2 - (i % 2) * em * 0.9;
              const tint = COLORS[(color + ring.o) % COLORS.length];
              return (
                <View
                  key={i}
                  style={{
                    position: 'absolute',
                    left: R + Math.sin(a) * d - em * 0.09,
                    top: R - Math.cos(a) * d - len / 2,
                    width: em * 0.18,
                    height: len,
                    transform: [{ rotate: `${a}rad` }],
                  }}
                >
                  <View style={{ height: len * 0.42, borderRadius: em, backgroundColor: tint }} />
                  <View style={{ height: len * 0.58, borderRadius: em, backgroundColor: tint, opacity: 0.35 }} />
                </View>
              );
            })}
          </Animated.View>
        );
      })}
    </View>
  ),
);

type Step = 'midnight' | 'pick' | 'gift';

const Scene: React.FC<{ onClose: () => void; onOpen: (city: string | null) => void }> = ({ onClose, onOpen }) => {
  const { width: sw, height: sh } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [step, setStep] = useState<Step>('midnight');
  const [chosen, setChosen] = useState<number | null>(null);
  const reduceMotion = useRef(false);
  const wish = useMemo(() => WISHES[Math.floor(Math.random() * WISHES.length)], []);

  const W = Math.min(sw, 460);
  const em = Math.min(W / 24, sh / 46);
  const digit = em * 7.2;
  const firstName = String((user as any)?.user_metadata?.first_name ?? '').trim();
  const hello = firstName && firstName !== 'Utilisateur' ? `Bonne année, ${firstName.replace(/-/g, '\u2011')} !` : 'Bonne année !';

  const v = useRef({
    roll: new Animated.Value(0),
    hello: new Animated.Value(0),
    midnight: new Animated.Value(1),
    pick: new Animated.Value(0),
    dim: new Animated.Value(0),
    flip: new Animated.Value(0),
    gift: new Animated.Value(0),
    zoom: new Animated.Value(0),
    bursts: BURSTS.map(() => new Animated.Value(0)),
  }).current;
  const show = useRef<Animated.CompositeAnimation | null>(null);
  const leaving = useRef(false);

  const toPick = () => {
    if (leaving.current) return;
    leaving.current = true;
    show.current?.stop();
    setStep('pick');
    Animated.parallel([to(v.midnight, 0, 400), to(v.dim, 1, 700), to(v.pick, 1, 650, 200)]).start();
  };

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (!alive) return;
        reduceMotion.current = reduce;
        if (reduce) {
          leaving.current = true;
          v.midnight.setValue(0);
          v.dim.setValue(1);
          v.pick.setValue(1);
          setStep('pick');
          return;
        }
        show.current = Animated.parallel([
          to(v.roll, 1, 900, 900, Easing.bezier(0.7, 0, 0.15, 1)),
          to(v.hello, 1, 700, 1650),
          ...v.bursts.map((b, i) => to(b, 1, 2100, 1500 + BURSTS[i].t, Easing.linear)),
        ]);
        show.current.start(({ finished }) => {
          if (finished && alive) toPick();
        });
      });
    return () => {
      alive = false;
      show.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (i: number) => {
    if (chosen !== null) return;
    setChosen(i);
    const reveal = () => {
      setStep('gift');
      to(v.zoom, 1, 5000).start();
    };
    if (reduceMotion.current) {
      v.pick.setValue(0);
      v.gift.setValue(1);
      reveal();
      return;
    }
    to(v.flip, 1, 480, 0, Easing.in(Easing.cubic)).start(() => {
      reveal();
      Animated.timing(v.gift, { toValue: 1, duration: 620, easing: Easing.out(Easing.back(1.1)), ...ND }).start();
    });
  };

  const sendWishes = () => {
    Share.share({ message: `Bonne année 2027 ! ${wish.share}\nhttps://www.akwahome.com/go/whatsapp` }).catch(() => {});
  };

  // Proportions exactes de la photo : son fondu vers le ciel n'est jamais rogné.
  const photoH = (sw * 640) / 560;
  const cardW = em * 7;
  const cardH = em * 11.4;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: NIGHT, overflow: 'hidden' }]} accessibilityViewIsModal>
      <Animated.View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: photoH, opacity: mix(v.dim, 0.9, 0.3) }}>
        <Image source={require('../../assets/newyear/nuit.jpg')} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      </Animated.View>

      {step !== 'gift' ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: v.midnight }]} pointerEvents={step === 'midnight' ? 'auto' : 'none'}>
          <Pressable style={StyleSheet.absoluteFill} onPress={toPick} accessibilityLabel={`${hello} 2027. Toucher pour continuer`}>
            {BURSTS.map((b, i) => (
              <Burst key={i} v={v.bursts[i]} size={b.r * em} color={b.c} left={b.x * sw} top={b.y * sh} em={em} />
            ))}
            <View style={{ position: 'absolute', top: sh * 0.27, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center' }}>
              <Text allowFontScaling={false} style={[styles.year, { fontSize: digit, lineHeight: digit * 1.1, height: digit * 1.1 }]}>
                202
              </Text>
              <View style={{ height: digit * 1.1, overflow: 'hidden' }}>
                <Animated.View style={{ transform: [{ translateY: mix(v.roll, 0, -digit * 1.1) }] }}>
                  {['6', '7'].map((d) => (
                    <Text key={d} allowFontScaling={false} style={[styles.year, { fontSize: digit, lineHeight: digit * 1.1, height: digit * 1.1 }]}>
                      {d}
                    </Text>
                  ))}
                </Animated.View>
              </View>
            </View>
            <Animated.Text
              numberOfLines={2}
              maxFontSizeMultiplier={1.2}
              style={[
                styles.hello,
                {
                  top: sh * 0.27 + digit * 1.25,
                  fontSize: em * 1.75,
                  lineHeight: em * 2.2,
                  opacity: v.hello,
                  transform: [{ translateY: mix(v.hello, 12, 0) }],
                },
              ]}
            >
              {hello}
            </Animated.Text>
          </Pressable>
        </Animated.View>
      ) : null}

      {step === 'pick' ? (
        <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center', opacity: v.pick }]}>
          <Animated.View style={{ marginTop: sh * 0.18, width: W - 48, transform: [{ translateY: mix(v.pick, 16, 0) }], opacity: mix(v.flip, 1, 0) }}>
            <Text maxFontSizeMultiplier={1.2} style={[styles.question, { fontSize: em * 1.95, lineHeight: em * 2.3 }]}>
              {'Où 2027 va-t-elle\nvous emmener ?'}
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.pickHint}>Choisissez une carte.</Text>
          </Animated.View>
          {[0, 2, 1].map((i) => {
            const side = i - 1;
            const mine = chosen === i;
            return (
              <Animated.View
                key={i}
                style={{
                  position: 'absolute',
                  left: sw / 2 - cardW / 2,
                  top: sh * 0.44,
                  zIndex: mine ? 3 : 1,
                  opacity: chosen !== null && !mine ? mix(v.flip, 1, 0) : 1,
                  transform: [
                    { perspective: 900 },
                    { translateX: mine ? mix(v.flip, side * em * 7.2, 0) : side * em * 7.2 },
                    { translateY: chosen !== null && !mine ? mix(v.flip, side ? em * 0.7 : 0, em * 14) : side ? em * 0.7 : 0 },
                    { rotate: mine ? deg(v.flip, `${side * 7}deg`, '0deg') : `${side * 7}deg` },
                    { scale: mine ? mix(v.flip, 1, 1.6) : 1 },
                    { rotateY: mine ? deg(v.flip, '0deg', '90deg') : '0deg' },
                  ],
                }}
              >
                <Pressable
                  onPress={() => choose(i)}
                  accessibilityRole="button"
                  accessibilityLabel={['Carte de gauche', 'Carte du milieu', 'Carte de droite'][i]}
                  style={({ pressed }) => [styles.card, { width: cardW, height: cardH, borderRadius: em * 1.2 }, pressed && { opacity: 0.9 }]}
                >
                  <View style={[styles.cardLine, { borderRadius: em * 0.85, margin: em * 0.45 }]}>
                    <Text allowFontScaling={false} style={[styles.cardNumber, { fontSize: em * 4.4, lineHeight: em * 5 }]}>27</Text>
                  </View>
                </Pressable>
              </Animated.View>
            );
          })}
        </Animated.View>
      ) : null}

      {step === 'gift' ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}>
          <Animated.View
            style={[
              styles.gift,
              { width: W - 28, transform: [{ perspective: 1100 }, { scale: mix(v.gift, 0.82, 1) }, { rotateY: deg(v.gift, '-90deg', '0deg') }] },
            ]}
          >
            <View style={{ flex: 1, overflow: 'hidden' }}>
              <Animated.Image
                source={wish.photo}
                accessibilityLabel={wish.name}
                resizeMode="cover"
                style={{ width: '100%', height: '100%', transform: [{ scale: mix(v.zoom, 1.12, 1) }] }}
              />
            </View>
            <View style={styles.panel}>
              <Text style={styles.kicker}>Votre première envie de 2027</Text>
              <Text style={styles.name} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>{wish.name}</Text>
              <Text style={styles.wish} maxFontSizeMultiplier={1.4}>{wish.wish}</Text>
              <Pressable onPress={() => onOpen(wish.city)} accessibilityRole="button" style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}>
                <Text style={styles.btnText} maxFontSizeMultiplier={1.2}>{wish.cta}</Text>
              </Pressable>
              <Pressable onPress={sendWishes} accessibilityRole="button" style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}>
                <Text style={styles.linkText} maxFontSizeMultiplier={1.2}>Envoyer mes vœux</Text>
              </Pressable>
            </View>
          </Animated.View>
        </View>
      ) : null}

      <Pressable
        onPress={onClose}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Fermer"
        style={[styles.close, { top: insets.top + 24, right: (sw - W) / 2 + 26 }, step !== 'gift' && styles.closeNight]}
      >
        <Ionicons name="close" size={20} color={step === 'gift' ? INK : '#fff'} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  year: { color: '#fff', fontWeight: '800', letterSpacing: -3, fontVariant: ['tabular-nums'], includeFontPadding: false },
  hello: { position: 'absolute', left: 24, right: 24, textAlign: 'center', color: '#fff', fontWeight: '700', letterSpacing: -0.3 },
  question: { color: '#fff', fontWeight: '700', textAlign: 'center', letterSpacing: -0.5 },
  pickHint: { color: 'rgba(255,255,255,0.85)', textAlign: 'center', fontSize: 16, marginTop: 10 },
  card: {
    backgroundColor: ORANGE,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  cardLine: { flex: 1, borderWidth: 1.5, borderColor: 'rgba(251,248,243,0.55)', alignItems: 'center', justifyContent: 'center' },
  cardNumber: { color: CREAM, fontWeight: '800', letterSpacing: -2, includeFontPadding: false },
  gift: { flex: 1, backgroundColor: CREAM, borderRadius: 26, overflow: 'hidden' },
  panel: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 12 },
  kicker: { fontSize: 14, fontWeight: '600', color: '#6B5B4B' },
  name: { fontSize: 38, lineHeight: 44, fontWeight: '800', letterSpacing: -1, color: INK, marginTop: 2 },
  wish: { fontSize: 16, lineHeight: 23, color: INK, marginTop: 4, marginBottom: 16 },
  btn: { minHeight: 52, borderRadius: 14, backgroundColor: ORANGE, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  btnText: { color: INK, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: INK, fontSize: 16, fontWeight: '700' },
  close: { position: 'absolute', width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(251,248,243,0.94)', alignItems: 'center', justifyContent: 'center' },
  closeNight: { backgroundColor: 'rgba(255,255,255,0.16)' },
});

export default NewYearPopup;
