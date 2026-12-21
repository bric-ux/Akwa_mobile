import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { useListingFacts } from '../hooks/useListingFacts';

type Facts = NonNullable<ReturnType<typeof useListingFacts>>;

const fcfa = (n: number, lang: 'fr' | 'en') => `${Math.round(n).toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR')} FCFA`;

/**
 * « En bref » (public visé, atouts, position dans la résidence).
 * Même contenu que la fiche du site (website/src/components/ListingBrief.tsx).
 */
export default function ListingBrief({
  facts,
  lang,
  onOpenListing,
}: {
  facts: Facts;
  maxGuests?: number | null;
  price?: number | null;
  lang: 'fr' | 'en';
  onOpenListing: (id: string) => void;
}) {
  const en = lang === 'en';
  const rows: [string, string][] = [];
  if (facts.ideal) rows.push([en ? 'Ideal for' : 'Idéal pour', facts.ideal]);
  if (facts.features.length)
    rows.push([
      en ? 'Highlights' : 'Atouts',
      facts.features.map((f, i) => (i ? f : f.charAt(0).toUpperCase() + f.slice(1))).join(', '),
    ]);

  if (facts.position?.length) {
    const pos = facts.position.join(', ');
    rows.push([en ? 'In the residence' : 'Dans la résidence', pos.charAt(0).toUpperCase() + pos.slice(1)]);
  }

  // « Dans la même résidence » retiré de la fiche (demande du 2026-12-21).
  if (!rows.length) return null;

  return (
    <>
      {rows.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{en ? 'At a glance' : 'En bref'}</Text>
          {rows.map(([k, v], i) => (
            <View key={k} style={[styles.row, i > 0 && styles.rowBorder]}>
              <Text style={styles.rowKey}>{k}</Text>
              <Text style={styles.rowValue}>{v}</Text>
            </View>
          ))}
        </View>
      )}

    </>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 25 },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: '#2c3e50', marginBottom: 10 },
  sub: { fontSize: 14, color: '#64748b', marginBottom: 8 },
  row: { paddingVertical: 10 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e2e8f0' },
  rowKey: { fontSize: 14, color: '#64748b', marginBottom: 2 },
  rowValue: { fontSize: 15, color: '#1e293b', lineHeight: 21 },
  list: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#e2e8f0' },
  item: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 10 },
  itemText: { flex: 1 },
  itemTitle: { fontSize: 15, fontWeight: '500', color: '#0f172a' },
  itemMeta: { fontSize: 13, color: '#64748b', marginTop: 2 },
  more: { marginTop: 10 },
  moreText: { fontSize: 14, fontWeight: '600', color: '#1e293b', textDecorationLine: 'underline' },
});
