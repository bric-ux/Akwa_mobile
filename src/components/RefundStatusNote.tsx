import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../contexts/LanguageContext';
import { formatPrice } from '../utils/priceCalculator';

/**
 * Remboursement d'une réservation annulée, tel que tenu par la base (refund_status).
 * Rien n'est affiché quand rien n'a été payé en ligne (espèces) : personne ne doit croire qu'on lui doit de l'argent.
 */
type Props = {
  refundStatus?: string | null;
  refundAmount?: number | null;
  refundedAt?: string | null;
  refundMethod?: string | null;
  formatAmount?: (n: number) => string;
};

const METHOD: Record<string, string> = {
  wave: 'Wave',
  card: 'carte bancaire',
  orange_money: 'Orange Money',
  mtn_money: 'MTN MoMo',
  moov_money: 'Moov Money',
  cash: 'espèces',
};

const RefundStatusNote: React.FC<Props> = ({ refundStatus, refundAmount, refundedAt, refundMethod, formatAmount }) => {
  const { t, language } = useLanguage();
  const amount = Number(refundAmount) || 0;
  if ((refundStatus !== 'due' && refundStatus !== 'refunded') || amount <= 0) return null;
  const fmt = formatAmount || formatPrice;
  const done = refundStatus === 'refunded';
  const date = refundedAt
    ? new Date(refundedAt).toLocaleDateString(language === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'long' })
    : '';
  const method = refundMethod ? METHOD[refundMethod] || '' : '';

  return (
    <View style={[styles.box, done ? styles.boxDone : styles.boxDue]}>
      <Ionicons name={done ? 'checkmark-circle' : 'time-outline'} size={18} color={done ? '#2E7D32' : '#b45309'} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>
          {done ? t('refund.doneTitle', { amount: fmt(amount) }) : t('refund.dueTitle', { amount: fmt(amount) })}
        </Text>
        <Text style={styles.sub}>
          {done
            ? method
              ? t('refund.doneSubMethod', { date, method })
              : t('refund.doneSub', { date })
            : t('refund.dueSub')}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  box: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderRadius: 10, padding: 12, marginTop: 8 },
  boxDue: { backgroundColor: '#fff7ed' },
  boxDone: { backgroundColor: '#e8f2ea' },
  title: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  sub: { fontSize: 13, color: '#475569', marginTop: 2, lineHeight: 18 },
});

export default RefundStatusNote;
