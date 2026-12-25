import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../../services/supabase';
import { getPriceForDate } from '../../utils/priceCalculator';

type Listing = {
  id: string;
  title: string;
  price_per_night: number | null;
  location_label: string | null;
  bedrooms: number | null;
  photo: string | null;
};

const cache = new Map<string, Listing | null>();

async function loadListing(propertyId: string): Promise<Listing | null> {
  if (cache.has(propertyId)) return cache.get(propertyId) ?? null;
  const { data } = await supabase
    .from('properties')
    .select('id, title, price_per_night, location_label, bedrooms, property_photos(url, is_main, display_order)')
    .eq('id', propertyId)
    .maybeSingle();
  if (!data) {
    cache.set(propertyId, null);
    return null;
  }
  const d = data as any;
  const photos = ((d.property_photos || []) as { url: string; is_main: boolean | null; display_order: number | null }[])
    .slice()
    .sort((a, b) => Number(!!b.is_main) - Number(!!a.is_main) || (a.display_order ?? 99) - (b.display_order ?? 99));
  // Prix du jour : prix personnalisé s'il y en a un, sinon prix de base.
  const base = d.price_per_night ?? null;
  const today = base ? await getPriceForDate(d.id, new Date(), base) : base;
  const listing: Listing = {
    id: d.id,
    title: d.title,
    price_per_night: today,
    location_label: d.location_label ?? null,
    bedrooms: d.bedrooms ?? null,
    photo: photos[0]?.url ?? null,
  };
  cache.set(propertyId, listing);
  return listing;
}

const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\u202f/g, ' ')} FCFA`;

/** Carte « logement proposé » : photo, titre, prix, bouton Voir et réserver. */
export default function MessageListingCard({ propertyId, note }: { propertyId: string; note?: string | null }) {
  const navigation = useNavigation<any>();
  const [listing, setListing] = useState<Listing | null | undefined>(cache.get(propertyId));
  useEffect(() => {
    let alive = true;
    loadListing(propertyId).then((l) => alive && setListing(l));
    return () => {
      alive = false;
    };
  }, [propertyId]);

  if (listing === null) return <Text style={styles.gone}>Ce logement n’est plus disponible.</Text>;
  const meta = [listing?.location_label, listing?.bedrooms ? `${listing.bedrooms} chambre${listing.bedrooms > 1 ? 's' : ''}` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={styles.card}>
      {listing?.photo ? <Image source={{ uri: listing.photo }} style={styles.photo} /> : <View style={[styles.photo, styles.ph]}><ActivityIndicator /></View>}
      <View style={styles.body}>
        <Text style={styles.kicker}>LOGEMENT PROPOSÉ</Text>
        <Text style={styles.title} numberOfLines={2}>{listing?.title ?? '…'}</Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
        {listing?.price_per_night ? (
          <Text style={styles.price}>
            {fcfa(listing.price_per_night)} <Text style={styles.per}>/ nuit</Text>
          </Text>
        ) : null}
        {note ? <Text style={styles.note}>{note}</Text> : null}
        <TouchableOpacity style={styles.cta} activeOpacity={0.85} onPress={() => navigation.navigate('PropertyDetails', { propertyId })}>
          <Text style={styles.ctaText}>Voir et réserver</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: 250, borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e5e5' },
  photo: { width: '100%', height: 140 },
  ph: { backgroundColor: '#f3f3f3', alignItems: 'center', justifyContent: 'center' },
  body: { padding: 12, gap: 3 },
  kicker: { fontSize: 10.5, fontWeight: '600', color: '#777', letterSpacing: 0.5 },
  title: { fontSize: 15, fontWeight: '700', color: '#1a1a1a' },
  meta: { fontSize: 13, color: '#777' },
  price: { fontSize: 15, fontWeight: '700', color: '#E8741A', marginTop: 2 },
  per: { fontSize: 13, fontWeight: '400', color: '#777' },
  note: { fontSize: 13, color: '#333', marginTop: 4 },
  cta: { marginTop: 8, height: 40, borderRadius: 8, backgroundColor: '#2E7D32', alignItems: 'center', justifyContent: 'center' },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  gone: { fontSize: 13, color: '#777' },
});
