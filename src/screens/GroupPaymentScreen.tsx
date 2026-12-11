import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Linking,
  Modal,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import {
  cancelGroupPayment,
  getGroupPayment,
  groupPaymentLink,
  payGroupRemaining,
  payGroupShare,
  paymentUrl,
  type GroupPayMethod,
  type GroupPayment,
  type GroupShare,
} from '../services/groupPaymentService';
import { openWavePayment } from '../services/wavePaymentService';

const fcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
const fmtDate = (d: string) =>
  new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });

const fmtTime = (d: string) =>
  new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fmtWhen = (d: string) =>
  new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function remainingLabel(deadline: string, now: number) {
  const ms = new Date(deadline).getTime() - now;
  if (ms <= 0) return 'terminé';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

function MethodPicker({ value, onChange }: { value: GroupPayMethod; onChange: (m: GroupPayMethod) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
      {(['wave', 'card'] as const).map((m) => (
        <TouchableOpacity
          key={m}
          onPress={() => onChange(m)}
          style={{
            flex: 1,
            borderWidth: 1,
            borderColor: value === m ? '#2E7D32' : '#ddd',
            borderRadius: 8,
            paddingVertical: 10,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontWeight: value === m ? '700' : '500', color: value === m ? '#111' : '#666' }}>
            {m === 'wave' ? 'Wave' : 'Carte bancaire'}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function GroupPaymentScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const code = String(route.params?.code ?? '').toUpperCase();
  const [group, setGroup] = useState<GroupPayment | null>(null);
  const [loading, setLoading] = useState(true);
  const [payMethod, setPayMethod] = useState<GroupPayMethod>('wave');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [payShare, setPayShare] = useState<GroupShare | null>(null);
  /** Part payée par son titulaire connecté (organisateur ou membre du voyage) : pas de nom ni de numéro à saisir. */
  const [payOwn, setPayOwn] = useState(false);
  const [payerName, setPayerName] = useState('');
  const [payerPhone, setPayerPhone] = useState('');
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const data = await getGroupPayment(code);
      if (!mounted.current) return;
      setGroup(data);
      setError(null);
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Rafraîchissement : à l'affichage, au retour de Wave (appli au premier plan) et toutes les 10 s.
  useFocusEffect(
    useCallback(() => {
      load();
      const id = setInterval(() => {
        setNow(Date.now());
        load();
      }, 10000);
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') load();
      });
      return () => {
        clearInterval(id);
        sub.remove();
      };
    }, [load]),
  );

  const link = groupPaymentLink(code);
  const collecting = group?.status === 'collecting';
  /** Part de l'organisateur pas encore payée : dates bloquées 10 min, les amis attendent. */
  const onHold = collecting && !!group?.hold_until;
  const isVehicle = group?.booking_type === 'vehicle';
  const pct = group ? Math.min(100, Math.round((group.paid_total / group.total_price) * 100)) : 0;
  const remaining = group ? Math.max(0, group.total_price - group.paid_total) : 0;

  const openWave = async (fn: () => Promise<{ url?: string; wave_launch_url?: string; method?: GroupPayMethod }>) => {
    setBusy(true);
    try {
      const res = await fn();
      const url = paymentUrl(res);
      if (!url) throw new Error('Paiement indisponible.');
      if (res.method === 'card') await Linking.openURL(url);
      else await openWavePayment(url);
    } catch (e) {
      Alert.alert('Paiement', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!group) return;
    try {
      await Share.share({
        message: `On ${isVehicle ? 'loue' : 'réserve'} « ${group.property.title} »${group.vehicle ? ' + une voiture avec chauffeur' : ''} du ${fmtDate(group.check_in_date)} au ${fmtDate(group.check_out_date)} ! Paie ta part (Wave ou carte) ici 👉 ${link}`,
      });
    } catch {
      /* partage annulé */
    }
  };

  const shareWhatsApp = async () => {
    if (!group) return;
    const text = `On ${isVehicle ? 'loue' : 'réserve'} « ${group.property.title} » ! Paie ta part (Wave ou carte) ici 👉 ${link}`;
    const url = `whatsapp://send?text=${encodeURIComponent(text)}`;
    try {
      if (await Linking.canOpenURL(url)) await Linking.openURL(url);
      else await share();
    } catch {
      await share();
    }
  };

  const confirmCancel = () => {
    Alert.alert('Annuler la cagnotte ?', 'Tous les participants qui ont payé seront remboursés.', [
      { text: 'Non', style: 'cancel' },
      {
        text: 'Oui, annuler',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await cancelGroupPayment(code);
            await load();
          } catch (e) {
            Alert.alert('Annulation', (e as Error).message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const renderStatus = () => {
    if (!group) return null;
    if (onHold && group.hold_until) {
      return (
        <View style={[styles.banner, styles.bannerWarn]}>
          <Ionicons name="time-outline" size={22} color="#e65100" />
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerTitle}>
              {group.is_organizer ? `Payez votre part avant ${fmtTime(group.hold_until)}` : `En attente de ${group.organizer_first_name || "l'organisateur"}`}
            </Text>
            <Text style={styles.bannerText}>
              {group.is_organizer
                ? `Les dates ne sont bloquées que 10 minutes tant que votre part n'est pas payée. Ensuite, vos amis auront jusqu'au ${fmtWhen(group.collect_until ?? group.deadline)} pour payer.`
                : `Les dates sont bloquées 10 minutes, le temps que ${group.organizer_first_name || "l'organisateur"} paie sa part (avant ${fmtTime(group.hold_until)}). Vous pourrez payer la vôtre juste après.`}
            </Text>
          </View>
        </View>
      );
    }
    if (group.status === 'collecting') return null;
    if (group.status === 'complete' || group.status === 'booking') {
      return (
        <View style={[styles.banner, styles.bannerOk]}>
          <ActivityIndicator color="#2E7D32" />
          <Text style={styles.bannerText}>Cagnotte complète ! Création de la réservation…</Text>
        </View>
      );
    }
    if (group.status === 'booked') {
      return (
        <View style={[styles.banner, styles.bannerOk]}>
          <Ionicons name="checkmark-circle" size={22} color="#2E7D32" />
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerTitle}>Cagnotte complète 🎉</Text>
            <Text style={styles.bannerText}>
              La réservation est faite. Si {isVehicle ? 'le propriétaire' : group.vehicle ? "l'hôte ou le propriétaire de la voiture" : "l'hôte"} doit l'accepter, il a 24 h pour répondre ; sans accord, chacun est
              remboursé automatiquement.
            </Text>
            {group.is_organizer && (
              <TouchableOpacity onPress={() => navigation.navigate('MyBookings')}>
                <Text style={styles.link}>Voir ma réservation</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      );
    }
    if (['refunding', 'refunded', 'expired', 'cancelled'].includes(group.status)) {
      return (
        <View style={[styles.banner, styles.bannerWarn]}>
          <Ionicons name="close-circle" size={22} color="#e65100" />
          <View style={{ flex: 1 }}>
            <Text style={styles.bannerTitle}>Cagnotte fermée</Text>
            <Text style={styles.bannerText}>
              {group.status_reason || "La réservation n'a pas été faite."}{' '}
              {group.status === 'refunded' ? 'Tous les paiements ont été remboursés.' : 'Chaque participant est remboursé (Wave ou carte).'}
            </Text>
          </View>
        </View>
      );
    }
    return (
      <View style={styles.banner}>
        <Text style={styles.bannerText}>Cagnotte en cours de vérification par l'équipe AkwaHome.</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Cagnotte</Text>
        <TouchableOpacity onPress={load} style={styles.backButton}>
          <Ionicons name="refresh" size={22} color="#333" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#2E7D32" />
        </View>
      ) : !group ? (
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>Cagnotte introuvable</Text>
          {error && <Text style={styles.muted}>{error}</Text>}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.card}>
            {group.property.photo && <Image source={{ uri: group.property.photo }} style={styles.photo} />}
            <View style={styles.cardBody}>
              <Text style={styles.muted}>Cagnotte de {group.organizer_first_name || 'votre ami'}</Text>
              <Text style={styles.title}>{group.property.title}</Text>
              <Text style={styles.muted}>
                {group.property.city ? `${group.property.city} · ` : ''}
                {isVehicle
                  ? `${fmtDate(group.check_in_date)}${group.check_out_date !== group.check_in_date ? ` → ${fmtDate(group.check_out_date)}` : ''} · location`
                  : `${fmtDate(group.check_in_date)} → ${fmtDate(group.check_out_date)} · ${group.guests_count} voyageur${group.guests_count > 1 ? 's' : ''}`}
              </Text>
            </View>
          </View>

          {group.vehicle && (
            <View style={[styles.card, { flexDirection: 'row' }]}>
              {group.vehicle.photo && <Image source={{ uri: group.vehicle.photo }} style={{ width: 96, height: 80 }} />}
              <View style={[styles.cardBody, { flex: 1 }]}>
                <Text style={[styles.muted, { color: '#2E7D32', fontWeight: '700' }]}>LE PLAN · VOITURE INCLUSE</Text>
                <Text style={{ fontSize: 15, fontWeight: '700', color: '#222' }} numberOfLines={1}>{group.vehicle.title}</Text>
                <Text style={styles.muted}>
                  {group.vehicle.with_driver ? 'Avec chauffeur · ' : ''}
                  {fmtDate(group.vehicle.start_datetime ?? group.check_in_date)} → {fmtDate(group.vehicle.end_datetime ?? group.check_out_date)}
                </Text>
                {group.property_total ? (
                  <Text style={styles.muted}>
                    Logement {fcfa(group.property_total)} + voiture {fcfa(group.vehicle.total)}
                  </Text>
                ) : null}
              </View>
            </View>
          )}

          {renderStatus()}

          <View style={styles.card}>
            <View style={styles.cardBody}>
              <View style={styles.rowBetween}>
                <Text style={styles.bigAmount}>{fcfa(group.paid_total)}</Text>
                <Text style={styles.muted}>sur {fcfa(group.total_price)}</Text>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${pct}%` }]} />
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.muted}>
                  {group.shares.filter((s) => s.status === 'paid').length} / {group.shares.length} parts payées
                </Text>
                {collecting && !onHold && <Text style={styles.muted}>Reste {remainingLabel(group.deadline, now)}</Text>}
                {onHold && <Text style={styles.muted}>Dates bloquées encore {remainingLabel(group.deadline, now)}</Text>}
              </View>
            </View>
          </View>

          <Text style={styles.sectionTitle}>Participants</Text>
          {group.shares.map((s, i) => (
            <View key={s.id} style={styles.shareRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.shareName} numberOfLines={1}>
                  {s.is_organizer
                    ? group.organizer_first_name || 'Organisateur'
                    : s.status === 'paid' && s.paid_by
                      ? s.paid_by
                      : s.label || `Part ${i + 1}`}
                </Text>
                <Text style={styles.muted}>{fcfa(s.amount)}</Text>
              </View>
              {s.status === 'paid' ? (
                <View style={styles.paidBadge}>
                  <Ionicons name="checkmark-circle" size={16} color="#2E7D32" />
                  <Text style={styles.paidText}>Payé</Text>
                </View>
              ) : collecting && s.is_organizer && group.is_organizer ? (
                <TouchableOpacity style={styles.waveBtnSmall} disabled={busy} onPress={() => { setPayOwn(true); setPayShare(s); }}>
                  <Text style={styles.waveBtnText}>Payer ma part</Text>
                </TouchableOpacity>
              ) : collecting && !group.is_organizer && !onHold && s.mine ? (
                <TouchableOpacity style={styles.waveBtnSmall} disabled={busy} onPress={() => { setPayOwn(true); setPayShare(s); }}>
                  <Text style={styles.waveBtnText}>Payer ma part</Text>
                </TouchableOpacity>
              ) : collecting && !group.is_organizer && !onHold && !s.member && !s.is_organizer ? (
                <TouchableOpacity style={styles.waveBtnSmall} disabled={busy} onPress={() => { setPayOwn(false); setPayShare(s); }}>
                  <Text style={styles.waveBtnText}>Payer cette part</Text>
                </TouchableOpacity>
              ) : s.member && !s.mine && !s.is_organizer && collecting ? (
                <Text style={styles.muted}>Part de {s.label || 'un membre'}</Text>
              ) : (
                <Text style={styles.muted}>En attente</Text>
              )}
            </View>
          ))}

          {collecting && (
            <>
              <Text style={styles.sectionTitle}>Partager la cagnotte</Text>
              <View style={styles.shareButtons}>
                <TouchableOpacity style={[styles.outlineBtn, { borderColor: '#25D366' }]} onPress={shareWhatsApp}>
                  <Ionicons name="logo-whatsapp" size={18} color="#128C7E" />
                  <Text style={[styles.outlineBtnText, { color: '#128C7E' }]}>WhatsApp</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.outlineBtn} onPress={share}>
                  <Ionicons name="share-social-outline" size={18} color="#333" />
                  <Text style={styles.outlineBtnText}>Partager</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.linkText} selectable>
                {link}
              </Text>
            </>
          )}

          {collecting && group.is_organizer && (
            <View style={{ gap: 8, marginTop: 8 }}>
              {remaining > 0 && !onHold && (
                <TouchableOpacity
                  style={styles.primaryBtn}
                  disabled={busy}
                  onPress={() => openWave(() => payGroupRemaining(code, payMethod))}
                >
                  {busy ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Payer le reste moi-même · {fcfa(remaining)}</Text>
                  )}
                </TouchableOpacity>
              )}
              {remaining > 0 && !onHold && <MethodPicker value={payMethod} onChange={setPayMethod} />}
              <TouchableOpacity style={styles.ghostBtn} disabled={busy} onPress={confirmCancel}>
                <Text style={styles.ghostBtnText}>Annuler la cagnotte</Text>
              </TouchableOpacity>
            </View>
          )}

          {!group.is_organizer && (group.just_paid === 'paid' || ['complete', 'booking', 'booked'].includes(group.status)) && (
            <View style={{ marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#eee' }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: '#222' }}>Et votre prochain séjour ?</Text>
              <Text style={[styles.muted, { marginTop: 4, lineHeight: 19 }]}>
                Organisez-le comme {group.organizer_first_name || 'votre ami'} : un logement, une voiture avec chauffeur si
                besoin, et chacun paie sa part depuis un lien.
              </Text>
              <TouchableOpacity
                onPress={() => (navigation as any).navigate('PlanBuilder')}
                style={{ alignSelf: 'flex-start', marginTop: 10, borderBottomWidth: 1, borderBottomColor: '#bbb', paddingBottom: 2 }}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#222' }}>Monter mon Plan</Text>
              </TouchableOpacity>
            </View>
          )}

          <Text style={[styles.muted, { marginTop: 16, fontSize: 12 }]}>
            Paiement sécurisé par Wave ou par carte. Si la cagnotte n'est pas complète à temps, si elle est annulée ou si{' '}
            {isVehicle ? 'le propriétaire' : "l'hôte"} refuse, chaque participant est remboursé sur le moyen utilisé.
          </Text>
        </ScrollView>
      )}

      <Modal visible={!!payShare} transparent animationType="slide" onRequestClose={() => setPayShare(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.title}>Payer {payShare ? fcfa(payShare.amount) : ''}</Text>
              <TouchableOpacity onPress={() => setPayShare(null)}>
                <Ionicons name="close" size={24} color="#333" />
              </TouchableOpacity>
            </View>
            {!payOwn && (
              <>
                <Text style={styles.inputLabel}>Votre nom</Text>
                <TextInput style={styles.input} value={payerName} onChangeText={setPayerName} placeholder="Prénom Nom" placeholderTextColor="#999" />
                <Text style={styles.inputLabel}>Votre numéro (confirmation et éventuel remboursement)</Text>
                <TextInput
                  style={styles.input}
                  value={payerPhone}
                  onChangeText={setPayerPhone}
                  keyboardType="phone-pad"
                  placeholder="07 12 34 56 78"
                  placeholderTextColor="#999"
                />
              </>
            )}
            <MethodPicker value={payMethod} onChange={setPayMethod} />
            <TouchableOpacity
              style={[styles.waveBtn, payMethod === 'card' && { backgroundColor: '#222' }, ((!payOwn && (!payerName.trim() || payerPhone.replace(/\D/g, '').length < 8)) || busy) && { opacity: 0.5 }]}
              disabled={(!payOwn && (!payerName.trim() || payerPhone.replace(/\D/g, '').length < 8)) || busy}
              onPress={() => {
                const s = payShare;
                setPayShare(null);
                if (s) openWave(() => payGroupShare(code, s.id, payerName.trim(), payerPhone, payMethod));
              }}
            >
              <Text style={styles.waveBtnText}>{payMethod === 'card' ? 'Payer par carte' : 'Payer avec Wave'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8f9fa' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e9ecef',
  },
  backButton: { padding: 8 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#222' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: '#222', marginBottom: 6 },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { backgroundColor: '#fff', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: '#eee' },
  photo: { width: '100%', height: 170 },
  cardBody: { padding: 14, gap: 6 },
  title: { fontSize: 18, fontWeight: '700', color: '#222' },
  muted: { fontSize: 13, color: '#666' },
  banner: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 12, backgroundColor: '#f1f3f5', alignItems: 'flex-start' },
  bannerOk: { backgroundColor: '#e8f5e9' },
  bannerWarn: { backgroundColor: '#fff3e0' },
  bannerTitle: { fontSize: 15, fontWeight: '700', color: '#222', marginBottom: 2 },
  bannerText: { fontSize: 13, color: '#333', lineHeight: 18, flexShrink: 1 },
  link: { color: '#2E7D32', fontWeight: '600', marginTop: 6, textDecorationLine: 'underline' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bigAmount: { fontSize: 22, fontWeight: '800', color: '#222' },
  progressTrack: { height: 10, borderRadius: 5, backgroundColor: '#eceff1', overflow: 'hidden', marginVertical: 4 },
  progressFill: { height: '100%', backgroundColor: '#2E7D32', borderRadius: 5 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#222', marginTop: 6 },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#eee',
    padding: 12,
  },
  shareName: { fontSize: 15, fontWeight: '600', color: '#222' },
  paidBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  paidText: { color: '#2E7D32', fontWeight: '600' },
  waveBtnSmall: { backgroundColor: '#1DC3E3', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  waveBtn: { backgroundColor: '#1DC3E3', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 14 },
  waveBtnText: { color: '#fff', fontWeight: '700' },
  shareButtons: { flexDirection: 'row', gap: 10 },
  outlineBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 10,
    paddingVertical: 12,
    backgroundColor: '#fff',
  },
  outlineBtnText: { fontWeight: '600', color: '#333' },
  linkText: { fontSize: 12, color: '#666', textAlign: 'center' },
  primaryBtn: { backgroundColor: '#2E7D32', borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '700' },
  ghostBtn: { paddingVertical: 12, alignItems: 'center' },
  ghostBtnText: { color: '#d32f2f', fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, paddingBottom: 36 },
  inputLabel: { fontSize: 13, color: '#555', marginTop: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 8, paddingHorizontal: 12, height: 46, fontSize: 15, color: '#222' },
});
