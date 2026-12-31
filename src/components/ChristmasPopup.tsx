import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { closeSeasonalPopup, isNewYearCampaign, useSeasonalCampaign } from '../services/seasonalPopup';

/**
 * Fenêtre de Noël, ouverte au tap sur la notification (type « seasonal », edge function seasonal-push).
 * Séquence : un cadeau tombe, se secoue et s'ouvre, gerbe d'étincelles, puis la carte se déploie
 * (guirlande, boules, neige, texte). Une seule fois par campagne et par téléphone.
 * Uniquement des déplacements, tailles et transparences (pilote natif) : fluide sur les petits téléphones.
 * « Réduire les animations » activé : la carte s'affiche directement.
 */

const ORANGE = '#FF7A1A';
const CREAM = '#FBF8F3';
const INK = '#24170B';
const GREEN = '#3F7D3C';
const GOLD = '#FFD166';
const seenKey = (c: string) => `seasonal_seen_${c}`;

const ND = { useNativeDriver: true } as const;
const at = (delay: number, anim: Animated.CompositeAnimation) => Animated.sequence([Animated.delay(delay), anim]);
const to = (v: Animated.Value, toValue: number, duration: number, easing = Easing.out(Easing.cubic)) =>
  Animated.timing(v, { toValue, duration, easing, ...ND });

const ChristmasPopup: React.FC = () => {
  const current = useSeasonalCampaign();
  const campaign = isNewYearCampaign(current) ? null : current;
  const [visible, setVisible] = useState(false);
  const { width: sw, height: sh } = useWindowDimensions();
  const W = Math.min(sw - 44, 380);

  // Une seule fois par campagne.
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

  if (!visible) return null;
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Scene W={W} sh={sh} onClose={close} />
    </Modal>
  );
};

const Scene: React.FC<{ W: number; sh: number; onClose: () => void }> = ({ W, sh, onClose }) => {
  const v = useRef({
    veil: new Animated.Value(0),
    giftY: new Animated.Value(-sh),
    giftShake: new Animated.Value(0),
    giftOut: new Animated.Value(0),
    lid: new Animated.Value(0),
    burst: new Animated.Value(0),
    card: new Animated.Value(0),
    l1: new Animated.Value(0),
    l2: new Animated.Value(0),
    l3: new Animated.Value(0),
    btn: new Animated.Value(0),
    sheen: new Animated.Value(0),
    twinkle: new Animated.Value(0),
    swing: new Animated.Value(0),
    snow: Array.from({ length: 18 }, (_, i) => new Animated.Value((i * 0.37) % 1)),
    hang: [0, 1, 2].map(() => new Animated.Value(0)),
    bulbs: Array.from({ length: 9 }, () => new Animated.Value(0)),
  }).current;

  const sparks = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => {
        const a = (i / 26) * Math.PI * 2 + (i % 2) * 0.12;
        const d = 110 + ((i * 23) % 80);
        return {
          dx: Math.cos(a) * d,
          dy: Math.sin(a) * d,
          size: 6 + ((i * 5) % 7),
          round: i % 3 === 0,
          color: [GOLD, CREAM, '#FFFFFF', GREEN, ORANGE][i % 5],
        };
      }),
    [],
  );

  // Guirlande : ampoules posées sur une courbe, d'un bord à l'autre de la carte.
  const bulbs = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => {
        const t = (i + 0.5) / 9;
        const u = 1 - t;
        const P = [[-4, 16], [W * 0.26, 72], [W * 0.74, 72], [W + 4, 16]];
        const x = u ** 3 * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t ** 3 * P[3][0];
        const y = u ** 3 * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t ** 3 * P[3][1];
        return { x, y, color: [CREAM, GOLD, GREEN, '#FFFFFF'][i % 4] };
      }),
    [W],
  );
  // Le fil de la guirlande : petits points sur la même courbe.
  const cord = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => {
        const t = i / 33;
        const u = 1 - t;
        const P = [[-4, 16], [W * 0.26, 72], [W * 0.74, 72], [W + 4, 16]];
        return {
          x: u ** 3 * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t ** 3 * P[3][0],
          y: u ** 3 * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t ** 3 * P[3][1],
        };
      }),
    [W],
  );

  const flakes = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        left: ((i * 37) % 100) / 100,
        size: 3 + ((i * 7) % 6),
        opacity: 0.3 + (i % 4) * 0.13,
        drift: ((i % 5) - 2) * 14,
        color: [CREAM, '#FFE2C7', '#FFFFFF'][i % 3],
      })),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const loops: Animated.CompositeAnimation[] = [];
    const finish = () => {
      v.veil.setValue(1);
      v.giftY.setValue(0);
      v.giftOut.setValue(1);
      v.lid.setValue(1);
      v.burst.setValue(1);
      v.card.setValue(1);
      [v.l1, v.l2, v.l3, v.btn, ...v.hang, ...v.bulbs].forEach((x) => x.setValue(1));
    };
    const startLoops = () => {
      loops.push(
        ...v.snow.map((f, i) => {
          const dur = 6000 + ((i * 3) % 6) * 1000;
          const start = (i * 0.37) % 1;
          return Animated.sequence([
            Animated.timing(f, { toValue: 1, duration: (1 - start) * dur, easing: Easing.linear, ...ND }),
            Animated.loop(
              Animated.sequence([
                Animated.timing(f, { toValue: 0, duration: 0, ...ND }),
                Animated.timing(f, { toValue: 1, duration: dur, easing: Easing.linear, ...ND }),
              ]),
            ),
          ]);
        }),
        Animated.loop(
          Animated.sequence([to(v.swing, 1, 1700, Easing.inOut(Easing.sin)), to(v.swing, 0, 1700, Easing.inOut(Easing.sin))]),
        ),
        Animated.loop(
          Animated.sequence([to(v.twinkle, 1, 800, Easing.inOut(Easing.quad)), to(v.twinkle, 0, 800, Easing.inOut(Easing.quad))]),
        ),
        Animated.loop(
          Animated.sequence([to(v.sheen, 1, 1300, Easing.inOut(Easing.quad)), Animated.delay(2300), to(v.sheen, 0, 0)]),
        ),
      );
      loops.forEach((l) => l.start());
    };

    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        if (reduce) {
          finish();
          return;
        }
        Animated.parallel([
          to(v.veil, 1, 450),
          at(250, Animated.timing(v.giftY, { toValue: 0, duration: 800, easing: Easing.out(Easing.back(1.4)), ...ND })),
          at(1100, Animated.timing(v.giftShake, { toValue: 1, duration: 500, easing: Easing.linear, ...ND })),
          at(1600, to(v.lid, 1, 550)),
          at(1650, Animated.timing(v.burst, { toValue: 1, duration: 1000, easing: Easing.out(Easing.cubic), ...ND })),
          at(1750, to(v.giftOut, 1, 300, Easing.in(Easing.quad))),
          at(1800, Animated.spring(v.card, { toValue: 1, friction: 6, tension: 60, ...ND })),
          ...v.bulbs.map((b, i) => at(2400 + i * 90, Animated.spring(b, { toValue: 1, friction: 4, tension: 160, ...ND }))),
          ...v.hang.map((h, i) =>
            at(2450 + i * 150, Animated.timing(h, { toValue: 1, duration: 1000, easing: Easing.out(Easing.back(1.6)), ...ND })),
          ),
          at(2700, to(v.l1, 1, 600)),
          at(2850, to(v.l2, 1, 600)),
          at(3000, to(v.l3, 1, 600)),
          at(3150, Animated.spring(v.btn, { toValue: 1, friction: 6, tension: 90, ...ND })),
        ]).start();
        startLoops();
      });
    return () => {
      cancelled = true;
      loops.forEach((l) => l.stop());
    };
  }, [v]);

  const rot = (x: Animated.Value, inR: number[], outR: string[]) => x.interpolate({ inputRange: inR, outputRange: outR });
  const shake = rot(v.giftShake, [0, 0.2, 0.4, 0.6, 0.8, 1], ['0deg', '-7deg', '6deg', '-4deg', '3deg', '0deg']);
  const swing = rot(v.swing, [0, 1], ['-7deg', '7deg']);
  const CARD_TOP_H = 220;

  // Pivot en haut du fil : décaler, tourner, recaler.
  const Bauble = ({ h, left, top, stringH, r, color, shade, delayIdx }: any) => (
    <Animated.View
      style={{
        position: 'absolute',
        left,
        top,
        width: r * 2,
        transform: [{ translateY: v.hang[delayIdx].interpolate({ inputRange: [0, 1], outputRange: [-190, 0] }) }],
      }}
    >
      <Animated.View
        style={{
          alignItems: 'center',
          transform: [{ translateY: -(stringH + r * 2 + 10) / 2 }, { rotate: swing }, { translateY: (stringH + r * 2 + 10) / 2 }],
        }}
      >
        <View style={{ width: 2, height: stringH, backgroundColor: CREAM }} />
        <View style={{ width: r * 0.5, height: 10, borderRadius: 2, backgroundColor: '#E9C46A' }} />
        <View style={{ width: r * 2, height: r * 2, borderRadius: r, backgroundColor: color, overflow: 'hidden' }}>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: r, backgroundColor: shade }} />
          {h ? <View style={{ position: 'absolute', left: 0, right: 0, top: r * 0.75, height: 4, backgroundColor: GREEN }} /> : null}
          {h ? <View style={{ position: 'absolute', left: 0, right: 0, top: r * 1.2, height: 4, backgroundColor: GREEN }} /> : null}
          <View style={{ position: 'absolute', left: r * 0.45, top: r * 0.4, width: r * 0.36, height: r * 0.36, borderRadius: r, backgroundColor: 'rgba(255,255,255,0.85)' }} />
        </View>
      </Animated.View>
    </Animated.View>
  );

  const Star = ({ size, style, delay }: { size: number; style: any; delay: number }) => (
    <Animated.View
      style={[
        style,
        {
          position: 'absolute',
          width: size,
          height: size,
          opacity: v.twinkle.interpolate({ inputRange: [0, 1], outputRange: delay ? [1, 0.35] : [0.35, 1] }),
          transform: [{ rotate: '45deg' }],
        },
      ]}
    >
      <View style={{ position: 'absolute', left: size * 0.42, top: 0, width: size * 0.16, height: size, borderRadius: 2, backgroundColor: CREAM }} />
      <View style={{ position: 'absolute', top: size * 0.42, left: 0, height: size * 0.16, width: size, borderRadius: 2, backgroundColor: CREAM }} />
    </Animated.View>
  );

  const line = (x: Animated.Value) => ({
    opacity: x,
    transform: [{ translateY: x.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }],
  });

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(28,20,12,0.7)', opacity: v.veil }]} />

      <View style={styles.center} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel="Joyeux Noël"
          style={[
            styles.card,
            {
              width: W,
              opacity: v.card.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
              transform: [
                { scale: v.card.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) },
                { translateY: v.card.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) },
              ],
            },
          ]}
        >
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {flakes.map((f, i) => (
              <Animated.View
                key={`f${i}`}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: `${f.left * 100}%`,
                  width: f.size,
                  height: f.size,
                  borderRadius: f.size,
                  backgroundColor: f.color,
                  opacity: f.opacity,
                  transform: [
                    { translateY: v.snow[i].interpolate({ inputRange: [0, 1], outputRange: [-30, 560] }) },
                    { translateX: v.snow[i].interpolate({ inputRange: [0, 1], outputRange: [0, f.drift] }) },
                  ],
                }}
              />
            ))}
          </View>

          <View style={{ height: CARD_TOP_H }}>
            {cord.map((c, i) => (
              <View key={`c${i}`} style={{ position: 'absolute', left: c.x - 1.5, top: c.y - 1.5, width: 3, height: 3, borderRadius: 2, backgroundColor: 'rgba(36,23,11,0.5)' }} />
            ))}
            {bulbs.map((b, i) => (
              <Animated.View
                key={`b${i}`}
                style={{
                  position: 'absolute',
                  left: b.x - 6,
                  top: b.y + 1,
                  width: 12,
                  height: 16,
                  borderRadius: 7,
                  backgroundColor: b.color,
                  opacity: i % 2 ? v.twinkle.interpolate({ inputRange: [0, 1], outputRange: [1, 0.45] }) : v.twinkle.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
                  transform: [{ scale: v.bulbs[i] }],
                }}
              />
            ))}
            <Bauble h left={W * 0.2} top={46} stringH={76} r={32} color={CREAM} shade="#efe2cf" delayIdx={0} />
            <Bauble left={W * 0.46} top={58} stringH={58} r={24} color={GREEN} shade="#346a32" delayIdx={1} />
            <Bauble left={W * 0.68} top={50} stringH={70} r={20} color={GOLD} shade="#f0bf4f" delayIdx={2} />
            <Star size={22} style={{ right: 26, top: 120 }} delay={0} />
            <Star size={15} style={{ left: 24, top: 150 }} delay={1} />
          </View>

          <View style={styles.panel}>
            <View style={styles.mask}>
              <Animated.Text style={[styles.title, line(v.l1)]}>Joyeux Noël !</Animated.Text>
            </View>
            <View style={styles.mask}>
              <Animated.Text style={[styles.body, line(v.l2)]}>
                Merci d'avoir voyagé et reçu avec nous cette année. Toute l'équipe AkwaHome vous souhaite de belles fêtes,
                en famille et partout en Côte d'Ivoire.
              </Animated.Text>
            </View>
            <View style={styles.mask}>
              <Animated.Text style={[styles.slogan, line(v.l3)]}>Ici, c’est chez vous !</Animated.Text>
            </View>
            <Animated.View
              style={{
                opacity: v.btn,
                transform: [
                  { translateY: v.btn.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
                  { scale: v.btn.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
                ],
              }}
            >
              <Pressable onPress={onClose} accessibilityRole="button" style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}>
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.sheen,
                    { transform: [{ translateX: v.sheen.interpolate({ inputRange: [0, 1], outputRange: [-W * 0.5, W * 1.1] }) }, { skewX: '-20deg' }] },
                  ]}
                />
                <Text style={styles.btnText}>Merci, joyeuses fêtes</Text>
              </Pressable>
            </Animated.View>
          </View>
        </Animated.View>

        {/* Cadeau et gerbe d'étincelles, au centre, par-dessus la carte. */}
        <View pointerEvents="none" style={styles.origin}>
          <Animated.View
            style={{
              position: 'absolute',
              left: -70,
              top: -70,
              width: 140,
              height: 140,
              borderRadius: 70,
              borderWidth: 3,
              borderColor: GOLD,
              opacity: v.burst.interpolate({ inputRange: [0, 0.01, 0.8, 1], outputRange: [0, 0.9, 0, 0] }),
              transform: [{ scale: v.burst.interpolate({ inputRange: [0, 0.8, 1], outputRange: [0.2, 2.6, 2.6] }) }],
            }}
          />
          {sparks.map((p, i) => (
            <Animated.View
              key={`s${i}`}
              style={{
                position: 'absolute',
                left: -p.size / 2,
                top: -p.size / 2,
                width: p.size,
                height: p.size,
                borderRadius: p.round ? p.size : 2,
                backgroundColor: p.color,
                opacity: v.burst.interpolate({ inputRange: [0, 0.01, 0.7, 1], outputRange: [0, 1, 1, 0] }),
                transform: [
                  { translateX: v.burst.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
                  { translateY: v.burst.interpolate({ inputRange: [0, 1], outputRange: [0, p.dy] }) },
                  { scale: v.burst.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
                  { rotate: v.burst.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '160deg'] }) },
                ],
              }}
            />
          ))}
          <Animated.View
            style={{
              position: 'absolute',
              left: -85,
              top: -95,
              width: 170,
              height: 180,
              opacity: v.giftOut.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
              transform: [
                { translateY: v.giftY },
                { translateY: 90 },
                { rotate: shake },
                { translateY: -90 },
                { scale: v.giftOut.interpolate({ inputRange: [0, 1], outputRange: [1, 1.25] }) },
              ],
            }}
          >
            <View style={styles.box}>
              <View style={styles.boxShade} />
              <View style={styles.ribbonV} />
            </View>
            <Animated.View
              style={[
                styles.lid,
                {
                  opacity: v.lid.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
                  transform: [
                    { translateX: v.lid.interpolate({ inputRange: [0, 1], outputRange: [0, 70] }) },
                    { translateY: v.lid.interpolate({ inputRange: [0, 1], outputRange: [0, -220] }) },
                    { rotate: v.lid.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '48deg'] }) },
                  ],
                },
              ]}
            >
              <View style={[styles.loop, { left: 44, transform: [{ rotate: '-28deg' }] }]} />
              <View style={[styles.loop, { left: 86, transform: [{ rotate: '28deg' }] }]} />
              <View style={styles.lidBody}>
                <View style={styles.ribbonLid} />
              </View>
              <View style={styles.knot} />
            </Animated.View>
          </Animated.View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  card: {
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: ORANGE,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 20 },
    elevation: 16,
  },
  panel: {
    backgroundColor: CREAM,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 22,
    gap: 10,
  },
  mask: { overflow: 'hidden' },
  title: { fontSize: 34, lineHeight: 38, fontWeight: '800', color: INK, letterSpacing: -0.6 },
  body: { fontSize: 16, lineHeight: 24, color: '#5f5143' },
  slogan: { fontSize: 15, fontWeight: '700', color: GREEN, marginTop: 2, marginBottom: 6 },
  btn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: ORANGE,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  sheen: { position: 'absolute', top: -10, bottom: -10, left: 0, width: 70, backgroundColor: 'rgba(255,255,255,0.28)' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  origin: { position: 'absolute', left: '50%', top: '50%', width: 0, height: 0 },
  box: { position: 'absolute', left: 14, bottom: 0, width: 142, height: 130, borderRadius: 10, backgroundColor: '#E8650A', overflow: 'hidden' },
  boxShade: { position: 'absolute', left: 0, right: 0, top: 0, height: 18, backgroundColor: '#cf5600' },
  ribbonV: { position: 'absolute', left: 58, top: 0, bottom: 0, width: 26, backgroundColor: CREAM },
  lid: { position: 'absolute', left: 0, top: 0, width: 170, height: 62 },
  lidBody: { position: 'absolute', left: 4, top: 30, width: 162, height: 30, borderRadius: 8, backgroundColor: ORANGE, overflow: 'hidden' },
  ribbonLid: { position: 'absolute', left: 68, top: 0, bottom: 0, width: 26, backgroundColor: CREAM },
  loop: { position: 'absolute', top: 6, width: 40, height: 26, borderRadius: 14, borderWidth: 7, borderColor: CREAM },
  knot: { position: 'absolute', left: 76, top: 21, width: 18, height: 18, borderRadius: 9, backgroundColor: GREEN },
});

export default ChristmasPopup;
