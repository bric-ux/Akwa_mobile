/**
 * Calendrier hôte simplifié : un toucher = une nuit fermée, un autre toucher = rouverte.
 * Rien n'est écrit avant « Enregistrer ». Réservations et imports (Airbnb, Booking…) ne se touchent pas.
 * Même principe sur le site (src/components/host/NightsCalendar.tsx).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, Modal, Alert, ActivityIndicator, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../services/supabase';
import { toDayStr } from '../../utils/blockedNights';
import {
  BlockedRow,
  manualClosedNights,
  nightsOf,
  periodShortcuts,
  planNightChanges,
} from '../../utils/nightChanges';

const GREEN = '#16a34a';
const INK = '#1f2328';
const MUTED = '#57606a';
const LINE = '#eef0f2';
const WEEK = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const dayLabel = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number);
  const wd = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][new Date(Date.UTC(y, m - 1, dd)).getUTCDay()];
  return `${wd} ${dd} ${MONTHS[m - 1]}`;
};
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;

type Listing = { id: string; title: string; location: string | null; photo: string | null };

export function useNightsCalendar(opts: {
  propertyId: string;
  blockedRows: BlockedRow[];
  isNightTaken: (date: Date) => boolean;
  userId: string | undefined;
  onSaved: () => Promise<void> | void;
}) {
  const { propertyId, blockedRows, isNightTaken, userId, onSaved } = opts;
  const [toClose, setToClose] = useState<Set<string>>(new Set());
  const [toOpen, setToOpen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [rangeMode, setRangeMode] = useState(false);

  useEffect(() => {
    setToClose(new Set());
    setToOpen(new Set());
    setRangeMode(false);
    setRangeStart(null);
  }, [propertyId]);

  const manual = useMemo(() => manualClosedNights(blockedRows), [blockedRows]);
  const today = toDayStr(new Date());

  const statusOf = (day: string, date: Date): 'past' | 'booked' | 'closed' | 'free' => {
    if (day < today) return 'past';
    if (manual.has(day)) return toOpen.has(day) ? 'free' : 'closed';
    if (isNightTaken(date)) return 'booked';
    return toClose.has(day) ? 'closed' : 'free';
  };

  /** Nuits libres d'une plage (les réservées et déjà fermées sont laissées telles quelles). */
  const freeNightsBetween = (start: string, end: string) =>
    nightsOf(start < end ? start : end, start < end ? end : start).filter((d) => {
      if (d < today || manual.has(d)) return false;
      const [y, m, dd] = d.split('-').map(Number);
      return !isNightTaken(new Date(y, m - 1, dd));
    });

  const tap = (day: string, date: Date) => {
    const s = statusOf(day, date);
    if (s === 'past') return;
    if (s === 'booked') {
      Alert.alert('Jour réservé', 'Ce jour est pris par une réservation ou par un autre site (Airbnb, Booking…). Il ne peut pas être modifié ici.');
      return;
    }
    if (rangeMode) {
      if (!rangeStart) {
        setRangeStart(day);
        return;
      }
      const nights = freeNightsBetween(rangeStart, day);
      setToClose((prev) => new Set([...prev, ...nights]));
      setRangeStart(null);
      setRangeMode(false);
      return;
    }
    if (manual.has(day)) {
      setToOpen((prev) => {
        const next = new Set(prev);
        next.has(day) ? next.delete(day) : next.add(day);
        return next;
      });
    } else {
      setToClose((prev) => {
        const next = new Set(prev);
        next.has(day) ? next.delete(day) : next.add(day);
        return next;
      });
    }
  };

  const closeRange = (start: string, end: string) => {
    const nights = freeNightsBetween(start, end);
    setToClose((prev) => new Set([...prev, ...nights]));
    return nights.length;
  };

  const save = async () => {
    if (!userId || saving) return;
    const plan = planNightChanges(blockedRows, toClose, toOpen);
    if (!plan.deleteIds.length && !plan.inserts.length) return;
    setSaving(true);
    const removed = blockedRows.filter((r) => plan.deleteIds.includes(r.id));
    try {
      if (plan.deleteIds.length) {
        const { error } = await supabase.from('blocked_dates').delete().in('id', plan.deleteIds);
        if (error) throw error;
      }
      if (plan.inserts.length) {
        const { error } = await supabase
          .from('blocked_dates')
          .insert(plan.inserts.map((r) => ({ ...r, property_id: propertyId, created_by: userId })));
        if (error) {
          // Remettre les périodes supprimées telles qu'elles étaient.
          if (removed.length) {
            await supabase.from('blocked_dates').insert(
              removed.map((r) => ({ property_id: propertyId, start_date: r.start_date, end_date: r.end_date, reason: r.reason ?? null, created_by: userId })),
            );
          }
          throw error;
        }
      }
      setToClose(new Set());
      setToOpen(new Set());
      await onSaved();
    } catch (e: any) {
      Alert.alert('Enregistrement impossible', e?.message || 'Réessayez dans un instant.');
    } finally {
      setSaving(false);
    }
  };

  return {
    statusOf, tap, save, saving, closeRange,
    pendingClose: toClose.size, pendingOpen: toOpen.size,
    rangeMode, rangeStart,
    startRangeMode: () => { setRangeMode(true); setRangeStart(null); },
    cancelRangeMode: () => { setRangeMode(false); setRangeStart(null); },
    reset: () => { setToClose(new Set()); setToOpen(new Set()); },
  };
}

type Cal = ReturnType<typeof useNightsCalendar>;

/** Photo, titre et « Changer » (si l'hôte a plusieurs logements). */
export function ListingSwitcher({ propertyId, userId, onSwitch }: { propertyId: string; userId?: string; onSwitch: (id: string) => void }) {
  const [current, setCurrent] = useState<Listing | null>(null);
  const [others, setOthers] = useState<Listing[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let off = false;
    (async () => {
      const { data: me } = await supabase.from('properties').select('id, title, location_label, host_id').eq('id', propertyId).maybeSingle();
      // Co-hôte : seulement ce logement (pas la liste de l'hôte).
      const hostId = (me as any)?.host_id && (me as any).host_id === userId ? userId : null;
      const { data: list } = hostId
        ? await supabase.from('properties').select('id, title, location_label').eq('host_id', hostId).eq('is_active', true).order('created_at', { ascending: false }).limit(30)
        : { data: [] as any[] };
      const ids = Array.from(new Set([propertyId, ...((list || []) as any[]).map((p) => p.id)]));
      const { data: photos } = await supabase.from('property_photos').select('property_id, url, is_main, created_at').in('property_id', ids).order('created_at', { ascending: true });
      const photoOf = (id: string) => {
        const ps = ((photos || []) as any[]).filter((p) => p.property_id === id);
        return (ps.find((p) => p.is_main) || ps[0])?.url || null;
      };
      const toListing = (p: any): Listing => ({ id: p.id, title: p.title || 'Mon logement', location: p.location_label || null, photo: photoOf(p.id) });
      if (off) return;
      if (me) setCurrent(toListing(me));
      setOthers(((list || []) as any[]).map(toListing));
    })();
    return () => { off = true; };
  }, [propertyId, userId]);

  const many = others.length > 1;
  return (
    <View style={s.listing}>
      {current?.photo ? <Image source={{ uri: current.photo }} style={s.thumb} /> : <View style={[s.thumb, { backgroundColor: '#f1f3f5' }]} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.listingTitle} numberOfLines={1}>{current?.title || ' '}</Text>
        <Text style={s.listingSub} numberOfLines={1}>
          {[current?.location, many ? plural(others.length, 'logement') : null].filter(Boolean).join(' · ') || ' '}
        </Text>
      </View>
      {many ? (
        <TouchableOpacity style={s.switchBtn} onPress={() => setOpen(true)} accessibilityLabel="Changer de logement">
          <Text style={s.switchText}>Changer</Text>
          <Ionicons name="chevron-down" size={14} color={INK} />
        </TouchableOpacity>
      ) : null}
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={() => setOpen(false)}>
          <View style={s.sheet}>
            <View style={s.grabber} />
            <Text style={s.sheetTitle}>Choisir le logement</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {others.map((l) => (
                <TouchableOpacity key={l.id} style={s.row} onPress={() => { setOpen(false); if (l.id !== propertyId) onSwitch(l.id); }}>
                  {l.photo ? <Image source={{ uri: l.photo }} style={s.thumbSm} /> : <View style={[s.thumbSm, { backgroundColor: '#f1f3f5' }]} />}
                  <Text style={[s.rowText, { flex: 1 }]} numberOfLines={2}>{l.title}</Text>
                  {l.id === propertyId ? <Ionicons name="checkmark" size={20} color={GREEN} /> : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

export function NightsCalendarBody({ cal, month, setMonth }: { cal: Cal; month: Date; setMonth: (d: Date) => void }) {
  const [sheet, setSheet] = useState(false);
  const [choice, setChoice] = useState<'weekend' | 'nextWeek' | 'month' | 'custom'>('weekend');
  const y = month.getFullYear();
  const m = month.getMonth();
  const first = new Date(y, m, 1);
  const offset = (first.getDay() + 6) % 7; // lundi en premier
  const count = new Date(y, m + 1, 0).getDate();
  const cells: (Date | null)[] = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => new Date(y, m, i + 1))];
  while (cells.length % 7) cells.push(null);
  const today = toDayStr(new Date());
  const shortcuts = periodShortcuts(today, toDayStr(first));
  const thisMonth = new Date();
  const canPrev = y > thisMonth.getFullYear() || (y === thisMonth.getFullYear() && m > thisMonth.getMonth());

  const options = [
    { key: 'weekend' as const, label: 'Ce week-end', sub: `Nuits du ${dayLabel(shortcuts.weekend.start)}${shortcuts.weekend.end !== shortcuts.weekend.start ? ` au ${dayLabel(shortcuts.weekend.end)}` : ''}` },
    { key: 'nextWeek' as const, label: 'La semaine prochaine', sub: `Du ${dayLabel(shortcuts.nextWeek.start)} au ${dayLabel(shortcuts.nextWeek.end)}` },
    { key: 'month' as const, label: `Tout ${MONTHS[m]}`, sub: `Du ${dayLabel(shortcuts.month.start)} au ${dayLabel(shortcuts.month.end)}` },
    { key: 'custom' as const, label: 'Choisir les dates', sub: 'Touchez le premier puis le dernier jour' },
  ];

  const applySheet = () => {
    setSheet(false);
    if (choice === 'custom') {
      cal.startRangeMode();
      return;
    }
    const r = shortcuts[choice];
    const n = cal.closeRange(r.start, r.end);
    if (n === 0) Alert.alert('Rien à fermer', 'Ces jours sont déjà fermés ou réservés.');
  };

  return (
    <View>
      <View style={s.monthRow}>
        <Text style={s.month}>
          {MONTHS[m].charAt(0).toUpperCase() + MONTHS[m].slice(1)} <Text style={s.year}>{y}</Text>
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <TouchableOpacity style={s.navBtn} disabled={!canPrev} onPress={() => setMonth(new Date(y, m - 1, 1))} accessibilityLabel="Mois précédent">
            <Ionicons name="chevron-back" size={20} color={canPrev ? INK : '#c9ced4'} />
          </TouchableOpacity>
          <TouchableOpacity style={s.navBtn} onPress={() => setMonth(new Date(y, m + 1, 1))} accessibilityLabel="Mois suivant">
            <Ionicons name="chevron-forward" size={20} color={INK} />
          </TouchableOpacity>
        </View>
      </View>

      {cal.rangeMode ? (
        <View style={s.rangeHint}>
          <Text style={s.rangeHintText}>
            {cal.rangeStart ? `Du ${dayLabel(cal.rangeStart)}. Touchez maintenant le dernier jour.` : 'Touchez le premier jour à fermer.'}
          </Text>
          <TouchableOpacity onPress={cal.cancelRangeMode} hitSlop={10}>
            <Text style={s.rangeCancel}>Annuler</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <Text style={s.hint}>Touchez un jour pour le fermer, touchez-le encore pour le rouvrir.</Text>
      )}

      <View style={s.grid}>
        {WEEK.map((w, i) => (
          <Text key={`w${i}`} style={s.weekday}>{w}</Text>
        ))}
        {cells.map((date, i) => {
          if (!date) return <View key={`e${i}`} style={s.cellWrap} />;
          const day = toDayStr(date);
          const st = cal.statusOf(day, date);
          const col = i % 7;
          let bandL = false;
          let bandR = false;
          if (st === 'booked') {
            const prev = new Date(y, m, date.getDate() - 1);
            const next = new Date(y, m, date.getDate() + 1);
            bandL = col > 0 && date.getDate() > 1 && cal.statusOf(toDayStr(prev), prev) === 'booked';
            bandR = col < 6 && date.getDate() < count && cal.statusOf(toDayStr(next), next) === 'booked';
          }
          const isStart = cal.rangeStart === day;
          return (
            <View key={day} style={s.cellWrap}>
              <TouchableOpacity
                onPress={() => cal.tap(day, date)}
                disabled={st === 'past'}
                accessibilityLabel={`${date.getDate()} ${MONTHS[m]}, ${st === 'closed' ? 'fermé' : st === 'booked' ? 'réservé' : st === 'past' ? 'passé' : 'libre'}`}
                style={[
                  s.cell,
                  st === 'free' && s.cellFree,
                  st === 'closed' && s.cellClosed,
                  st === 'booked' && [s.cellBooked, bandL && s.bandL, bandR && s.bandR],
                  isStart && s.cellStart,
                ]}
              >
                {st === 'closed' ? <View style={s.strike} pointerEvents="none" /> : null}
                <Text
                  style={[
                    s.cellText,
                    st === 'past' && { color: '#c9ced4' },
                    st === 'closed' && { color: '#6b7280', fontWeight: '600' },
                    st === 'booked' && { color: '#9a3412', fontWeight: '700' },
                    day === today && { textDecorationLine: 'underline' },
                  ]}
                >
                  {date.getDate()}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>

      <View style={s.legend}>
        <View style={s.legendItem}><View style={[s.legendBox, { borderWidth: 1, borderColor: '#d0d7de' }]} /><Text style={s.legendText}>Libre</Text></View>
        <View style={s.legendItem}><View style={[s.legendBox, { backgroundColor: '#e5e7eb' }]}><View style={s.strikeSm} /></View><Text style={s.legendText}>Fermé par vous</Text></View>
        <View style={s.legendItem}><View style={[s.legendBox, { backgroundColor: '#FFE4CF' }]} /><Text style={s.legendText}>Réservé</Text></View>
      </View>

      <TouchableOpacity style={s.linkRow} onPress={() => setSheet(true)}>
        <Text style={s.linkText}>Fermer plusieurs jours d'un coup</Text>
        <Ionicons name="chevron-forward" size={18} color="#8c959f" />
      </TouchableOpacity>

      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={() => setSheet(false)}>
          <TouchableOpacity activeOpacity={1} style={s.sheet}>
            <View style={s.grabber} />
            <View style={s.sheetHead}>
              <Text style={[s.sheetTitle, { paddingHorizontal: 0, paddingVertical: 0 }]}>Fermer plusieurs jours</Text>
              <TouchableOpacity onPress={() => setSheet(false)} hitSlop={10} accessibilityLabel="Fermer">
                <Ionicons name="close" size={22} color={MUTED} />
              </TouchableOpacity>
            </View>
            {options.map((o) => (
              <TouchableOpacity key={o.key} style={s.row} onPress={() => setChoice(o.key)} accessibilityRole="radio" accessibilityState={{ selected: choice === o.key }}>
                <View style={[s.radio, choice === o.key && s.radioOn]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowText}>{o.label}</Text>
                  <Text style={s.rowSub}>{o.sub}</Text>
                </View>
              </TouchableOpacity>
            ))}
            <Text style={s.sheetNote}>Les jours déjà réservés ne changent pas. Rien n'est enregistré avant « Enregistrer ».</Text>
            <TouchableOpacity style={s.primary} onPress={applySheet}>
              <Text style={s.primaryText}>{choice === 'custom' ? 'Choisir sur le calendrier' : 'Fermer ces jours'}</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

export function NightsSaveBar({ cal, savedAt }: { cal: Cal; savedAt: number | null }) {
  const parts: string[] = [];
  if (cal.pendingClose) parts.push(`${plural(cal.pendingClose, 'jour')} à fermer`);
  if (cal.pendingOpen) parts.push(`${cal.pendingOpen} à rouvrir`);
  const has = parts.length > 0;
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.bar, { paddingBottom: 12 + insets.bottom }]}>
      <Text style={s.barText} numberOfLines={2}>
        {has ? parts.join(' · ') : savedAt ? 'Enregistré. Votre calendrier est à jour.' : 'Aucune modification en cours'}
      </Text>
      {has ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TouchableOpacity onPress={cal.reset} hitSlop={8} disabled={cal.saving}>
            <Text style={s.undo}>Annuler</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.saveBtn} onPress={cal.save} disabled={cal.saving}>
            {cal.saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Enregistrer</Text>}
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  listing: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 14, backgroundColor: '#fff' },
  thumb: { width: 48, height: 48, borderRadius: 10 },
  thumbSm: { width: 40, height: 40, borderRadius: 8 },
  listingTitle: { fontSize: 15, fontWeight: '700', color: INK },
  listingSub: { fontSize: 13, color: '#6b7280', marginTop: 2 },
  switchBtn: { height: 36, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#d0d7de', flexDirection: 'row', alignItems: 'center', gap: 4 },
  switchText: { fontSize: 13, fontWeight: '600', color: INK },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 6 },
  month: { fontSize: 26, fontWeight: '800', color: INK, letterSpacing: -0.4 },
  year: { fontWeight: '500', color: '#9ca3af' },
  navBtn: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  hint: { marginHorizontal: 20, marginTop: 2, marginBottom: 10, fontSize: 14, lineHeight: 20, color: MUTED },
  rangeHint: { marginHorizontal: 20, marginTop: 4, marginBottom: 10, padding: 10, borderRadius: 10, backgroundColor: '#dcfce7', flexDirection: 'row', alignItems: 'center', gap: 10 },
  rangeHintText: { flex: 1, fontSize: 14, color: '#14532d', fontWeight: '600' },
  rangeCancel: { fontSize: 14, color: '#14532d', textDecorationLine: 'underline' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 12, fontWeight: '600', color: '#8c959f', paddingBottom: 6 },
  cellWrap: { width: `${100 / 7}%`, height: 50, paddingVertical: 2 },
  cell: { flex: 1, marginHorizontal: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  cellFree: { backgroundColor: '#fff', borderWidth: 1, borderColor: LINE },
  cellClosed: { backgroundColor: '#e5e7eb' },
  cellBooked: { backgroundColor: '#FFE4CF' },
  bandL: { marginLeft: 0, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  bandR: { marginRight: 0, borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  cellStart: { borderWidth: 2, borderColor: GREEN },
  cellText: { fontSize: 16, color: INK, fontWeight: '500' },
  strike: { position: 'absolute', width: '140%', height: 1.5, backgroundColor: '#b6bcc4', transform: [{ rotate: '-45deg' }] },
  strikeSm: { position: 'absolute', top: 6, left: -3, width: 20, height: 1.5, backgroundColor: '#9ca3af', transform: [{ rotate: '-45deg' }] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginHorizontal: 20, marginTop: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBox: { width: 14, height: 14, borderRadius: 4, overflow: 'hidden' },
  legendText: { fontSize: 12, color: MUTED },
  linkRow: { marginHorizontal: 20, marginTop: 16, height: 52, borderTopWidth: 1, borderBottomWidth: 1, borderColor: LINE, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkText: { fontSize: 15, fontWeight: '600', color: INK },
  backdrop: { flex: 1, backgroundColor: 'rgba(17,24,39,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: 28, paddingTop: 8 },
  grabber: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#d0d7de', alignSelf: 'center', marginBottom: 6 },
  sheetHead: { height: 52, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: INK, paddingHorizontal: 20, paddingVertical: 12 },
  row: { minHeight: 60, paddingHorizontal: 20, paddingVertical: 8, borderTopWidth: 1, borderColor: LINE, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowText: { fontSize: 16, fontWeight: '600', color: INK },
  rowSub: { fontSize: 13, color: '#6b7280', marginTop: 2 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#b6bcc4' },
  radioOn: { borderWidth: 6, borderColor: GREEN },
  sheetNote: { marginHorizontal: 20, marginTop: 12, fontSize: 14, lineHeight: 20, color: MUTED },
  primary: { marginHorizontal: 20, marginTop: 16, height: 50, borderRadius: 10, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  bar: { minHeight: 72, paddingHorizontal: 20, paddingVertical: 12, backgroundColor: '#fff', borderTopWidth: 1, borderColor: LINE, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  barText: { flex: 1, fontSize: 14, color: MUTED, lineHeight: 19 },
  undo: { fontSize: 14, color: MUTED, textDecorationLine: 'underline' },
  saveBtn: { height: 48, paddingHorizontal: 22, borderRadius: 10, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center', minWidth: 120 },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
