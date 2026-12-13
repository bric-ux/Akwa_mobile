import { useEffect, useMemo, useState } from "react";
import { supabase } from "../services/supabase";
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

  return useMemo(() => {
    if (!property?.id) return null;
    // L'annonce affichée fait foi (données complètes), les autres viennent de la requête.
    const all = [property, ...hostListings.filter((o) => o.id !== property.id)];
    const short = isShortListingName(property.title);
    const headlineFr = listingHeadlines(all, "fr").get(property.id) || "";
    const headline = lang === "en" ? listingHeadlines(all, "en").get(property.id) || "" : headlineFr;
    const siblings = sameResidence(property, all);
    const headlinesUi = lang === "en" ? listingHeadlines(all, "en") : listingHeadlines(all, "fr");
    return {
      /** Le nom de l'hôte est trop court pour distinguer l'annonce : on affiche le titre descriptif. */
      useHeadline: short && !!headline,
      headline,
      headlineFr,
      ideal: idealFor(property, lang),
      perPerson: pricePerPerson(property),
      features: listingFeatures(property, lang),
      position: residencePosition(property, siblings, lang),
      siblings: siblings.map((s) => ({ ...s, headline: headlinesUi.get(s.id) || s.title || "" })),
    };
  }, [property, hostListings, lang]);
}
