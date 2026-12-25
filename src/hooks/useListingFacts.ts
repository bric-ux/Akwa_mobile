import { useEffect, useMemo, useState } from "react";
import { supabase } from "../services/supabase";
import { getPricesForDateBatch } from "../utils/priceCalculator";
import {
  idealFor,
  isShortListingName,
  listingFeatures,
  listingHeadlines,
  pricePerPerson,
  residencePosition,
  sameResidence,
  type ListingFactsInput,
} from "../lib/listingFacts";

export type ResidenceSibling = ListingFactsInput & { slug?: string | null; city_slug?: string | null };

/**
 * Faits d'une annonce (src/lib/listingFacts.js, copie du site) et logements de la même résidence
 * (même hôte, même nom). Même calcul que la fiche du site (website/src/hooks/useListingFacts.ts), pour que
 * le site et l'app affichent le même titre et le même « En bref ».
 */
export function useListingFacts(property: ResidenceSibling | null | undefined, lang: "fr" | "en") {
  const [hostListings, setHostListings] = useState<ResidenceSibling[]>([]);
  const hostId = property?.host_id || null;

  useEffect(() => {
    if (!hostId) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("properties")
        .select("id,slug,city_slug,title,description,property_type,bedrooms,max_guests,price_per_night,host_id,amenities")
        .eq("host_id", hostId)
        .eq("is_active", true)
        .eq("is_hidden", false)
        .limit(100);
      if (!cancelled && data) setHostListings(data as ResidenceSibling[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [hostId]);

  // Prix du jour (prix personnalisé s'il y en a un) pour l'annonce et les autres logements de la résidence.
  const [special, setSpecial] = useState<Record<string, number>>({});
  const priceIdsKey = [property?.id, ...hostListings.map((o) => o.id)].filter(Boolean).join(",");
  useEffect(() => {
    if (!priceIdsKey) return;
    let cancelled = false;
    (async () => {
      const ids = priceIdsKey.split(",");
      const res = await getPricesForDateBatch(ids, new Date(), new Map());
      const m: Record<string, number> = Object.fromEntries(res);
      if (!cancelled) setSpecial(m);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [priceIdsKey]);

  return useMemo(() => {
    if (!property?.id) return null;
    const priced = <T extends { id: string; price_per_night?: unknown }>(o: T): T =>
      Number(special[o.id]) > 0 ? { ...o, price_per_night: Number(special[o.id]) } : o;
    const p = priced(property);
    // L'annonce affichée fait foi (données complètes), les autres viennent de la requête.
    const all = [p, ...hostListings.filter((o) => o.id !== p.id).map(priced)];
    const short = isShortListingName(p.title);
    const headlineFr = listingHeadlines(all, "fr").get(p.id) || "";
    const headline = lang === "en" ? listingHeadlines(all, "en").get(p.id) || "" : headlineFr;
    const siblings = sameResidence(p, all);
    const headlinesUi = lang === "en" ? listingHeadlines(all, "en") : listingHeadlines(all, "fr");
    return {
      /** Le nom de l'hôte est trop court pour distinguer l'annonce : on affiche le titre descriptif. */
      useHeadline: short && !!headline,
      headline,
      headlineFr,
      ideal: idealFor(p, lang),
      perPerson: pricePerPerson(p),
      features: listingFeatures(p, lang),
      position: residencePosition(p, siblings, lang),
      siblings: siblings.map((s) => ({ ...s, headline: headlinesUi.get(s.id) || s.title || "" })),
    };
  }, [property, hostListings, lang, special]);
}
