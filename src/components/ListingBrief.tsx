import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { useListingFacts } from '../hooks/useListingFacts';

type Facts = NonNullable<ReturnType<typeof useListingFacts>>;

const fcfa = (n: number, lang: 'fr' | 'en') => `${Math.round(n).toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR')} FCFA`;

/**
 * « En bref » (public visé, prix par personne, atouts) et logements de la même résidence.
 * Même contenu que la fiche du site (website/src/components/ListingBrief.tsx).
 */
export default function ListingBrief({
  facts,
  maxGuests,
  price,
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
  const [showAll, setShowAll] = useState(false);
  const rows: [string, string][] = [];
  if (facts.ideal) rows.push([en ? 'Ideal for' : 'Idéal pour', facts.ideal]);
  if (facts.perPerson && maxGuests && price)
    rows.push([
      en ? 'Per person' : 'Par personne',
      en
        ? `About ${fcfa(facts.perPerson, lang)} per night (${fcfa(price, lang)} for ${maxGuests})`
        : `Environ ${fcfa(facts.perPerson, lang)} la nuit (${fcfa(price, lang)} pour ${maxGuests})`,
    ]);
  if (facts.features.length)
    rows.push([
      en ? 'Highlights' : 'Atouts',
      facts.features.map((f, i) => (i ? f : f.charAt(0).toUpperCase() + f.slice(1))).join(', '),
    ]);

  const siblings = facts.siblings;
  const visible = showAll ? siblings : siblings.slice(0, 5);
  if (!rows.length && !siblings.length) return null;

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

      {siblings.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{en ? 'In the same residence' : 'Dans la même résidence'}</Text>
          <Text style={styles.sub}>
            {en
              ? `${siblings.length} other place${siblings.length > 1 ? 's' : ''} from the same host, by size.`
              : `${siblings.length} autre${siblings.length > 1 ? 's' : ''} logement${siblings.length > 1 ? 's' : ''} du même hôte, du plus petit au plus grand.`}
          </Text>
          <View style={styles.list}>
            {visible.map((s, i) => (
              <TouchableOpacity
                key={s.id}
                style={[styles.item, i > 0 && styles.rowBorder]}
                onPress={() => onOpenListing(s.id)}
                accessibilityRole="link"
              >
                <View style={styles.itemText}>
                  <Text style={styles.itemTitle}>{s.headline}</Text>
                  <Text style={styles.itemMeta}>
                    {s.max_guests} {en ? 'guests' : 'voyageurs'}
                    {s.price_per_night ? ` · ${fcfa(s.price_per_night, lang)} / ${en ? 'night' : 'nuit'}` : ''}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
              </TouchableOpacity>
            ))}
          </View>
          {siblings.length > 5 && (
            <TouchableOpacity onPress={() => setShowAll((v) => !v)} style={styles.more}>
              <Text style={styles.moreText}>
                {showAll ? (en ? 'Show less' : 'Réduire') : en ? `Show all ${siblings.length}` : `Voir les ${siblings.length}`}
              </Text>
            </TouchableOpacity>
          )}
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
