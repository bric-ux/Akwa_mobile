/**
 * COPIE de website/src/content/listingFacts.js : modifier les deux ensemble.
 * Faits d'une annonce, tirés de ses vraies données (type, chambres, capacité, prix, équipements,
 * description de l'hôte) : titre descriptif, « idéal pour », prix par personne, logements de la
 * même résidence, tailles de groupe d'une ville.
 * Module JavaScript pur, partagé par la fiche React (PropertyDetailsUpdated), la page ville
 * (CityLandingPage) et le pré-rendu SEO (scripts/postbuild-prerender-seo.mjs). Copie à l'identique
 * dans l'app : app/src/lib/listingFacts.js. Types : listingFacts.d.ts.
 *
 * Pourquoi : un même hôte publie souvent plusieurs logements sous un seul nom (« Oasis Assinie » ×20).
 * Sans ces faits, Google voit des pages presque identiques et n'en indexe qu'une.
 */

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{20E3}]/gu;
const strip = (t) => String(t || "").replace(EMOJI, " ").replace(/\s+/g, " ").trim();
const fold = (t) => strip(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const amenityNames = (p) =>
  [...(p?.amenities || []), ...(p?.custom_amenities || [])]
    .map((a) => (typeof a === "string" ? a : a?.name))
    .filter(Boolean)
    .map(fold);
const hasAmenity = (p, re) => amenityNames(p).some((a) => re.test(a));

/** Nom court (≤ 3 mots, ex. « Oasis Assinie ») : souvent partagé par plusieurs logements du même hôte. */
export function isShortListingName(title) {
  return strip(title).split(" ").filter(Boolean).length <= 3;
}

const KINDS = {
  villa: ["Villa", "Villa"],
  studio: ["Studio", "Studio"],
  house: ["Maison", "House"],
  eco_lodge: ["Éco-lodge", "Eco-lodge"],
  apartment: ["Appartement", "Apartment"],
  duplex: ["Duplex", "Duplex"],
  room: ["Chambre", "Room"],
  guesthouse: ["Maison d'hôtes", "Guesthouse"],
};

/** « Villa », « Studio »… : type déclaré, sinon déduit du titre ou de la description. */
export function listingKind(p, lang = "fr") {
  const i = lang === "en" ? 1 : 0;
  const declared = KINDS[String(p?.property_type || "").toLowerCase()];
  if (declared) return declared[i];
  const text = fold(`${p?.title || ""} ${p?.description || ""}`);
  for (const [re, key] of [
    [/\bvilla\b/, "villa"],
    [/\bduplex\b/, "duplex"],
    [/\bstudio\b/, "studio"],
    [/eco.?lodge/, "eco_lodge"],
    [/\bmaison\b/, "house"],
    [/appartement/, "apartment"],
    [/\bchambre\b/, "room"],
  ]) {
    if (re.test(text)) return KINDS[key][i];
  }
  return lang === "en" ? "Furnished place" : "Logement meublé";
}

/**
 * Atouts, du plus recherché au moins recherché : piscine ou jacuzzi, puis l'emplacement
 * (lagune, mer), pris dans la description de l'hôte ou dans les équipements.
 * @returns {string[]}
 */
export function listingFeatures(p, lang = "fr") {
  const en = lang === "en";
  const d = fold(p?.description);
  const out = [];
  if (hasAmenity(p, /jacuzzi|\bspa\b/) || /jacuzzi/.test(d)) out.push(en ? "jacuzzi" : "jacuzzi");
  if (hasAmenity(p, /piscine|pool/) || /piscine/.test(d)) out.push(en ? "pool" : "piscine");
  if (/(bord|bordure) de (la )?lagune|pieds dans l.eau/.test(d)) out.push(en ? "on the lagoon" : "au bord de la lagune");
  else if (/vue (sur )?(la )?lagune/.test(d)) out.push(en ? "lagoon view" : "vue sur la lagune");
  else if (/(non loin|pres|proche) de (la )?lagune/.test(d)) out.push(en ? "near the lagoon" : "près de la lagune");
  else if (/(bord|bordure) de (la )?mer|front de mer/.test(d)) out.push(en ? "by the sea" : "en bord de mer");
  else if (hasAmenity(p, /acces plage|beach/) || /plage a \d+ ?min/.test(d)) out.push(en ? "near the beach" : "près de la plage");
  return out;
}

/** Équipements de second rang, pour départager deux logements aux mêmes chiffres. */
const EXTRAS = [
  [/salle de sport|gym/, null, ["salle de sport", "gym"]],
  [null, /(aire|air|terrain) de jeu/, ["aire de jeux", "play area"]],
  [/jardin|garden/, null, ["jardin", "garden"]],
  [/balcon|terrasse|terrace/, null, ["terrasse", "terrace"]],
  [/groupe electrogene|generator/, null, ["groupe électrogène", "generator"]],
  [null, /entierement equipe|tout equipe/, ["équipement complet", "full equipment"]],
];
const extrasOf = (p, lang) =>
  EXTRAS.filter(([am, desc]) => (am && hasAmenity(p, am)) || (desc && desc.test(fold(p?.description)))).map(
    ([, , label]) => label[lang === "en" ? 1 : 0],
  );

const joinFr = (items, en) => {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} ${en ? "and" : "et"} ${items[items.length - 1]}`;
};

/**
 * Titre descriptif : « Villa 10 chambres avec piscine, au bord de la lagune ».
 * @param {string[]} [extra] atouts ajoutés pour départager (cf. listingHeadlines)
 */
export function listingHeadline(p, lang = "fr", extra = []) {
  const en = lang === "en";
  const kind = listingKind(p, lang);
  const beds = Number(p?.bedrooms) || 0;
  const isStudio = /studio/i.test(kind);
  const bedsBit = !isStudio && beds > 0 ? ` ${beds} ${en ? (beds > 1 ? "bedrooms" : "bedroom") : beds > 1 ? "chambres" : "chambre"}` : "";
  const feats = listingFeatures(p, lang);
  const amenities = feats.filter((f) => /piscine|pool|jacuzzi/.test(f));
  const place = feats.filter((f) => !amenities.includes(f));
  const withItems = [...amenities, ...extra];
  const withBit = withItems.length ? ` ${en ? "with" : "avec"} ${joinFr(withItems, en)}` : "";
  const placeBit = place.length ? `${withBit ? "," : ""} ${place[0]}` : "";
  return `${kind}${bedsBit}${withBit}${placeBit}`;
}

/** Libellé de capacité : « 25 pers. » / « 25 guests ». */
export function guestsLabel(p, lang = "fr") {
  const g = Number(p?.max_guests) || 0;
  if (!g) return "";
  return lang === "en" ? `${g} guest${g > 1 ? "s" : ""}` : `${g} pers.`;
}

/** Clé de « résidence » : même hôte et même nom d'annonce (sans émojis ni casse). */
export const residenceKey = (p) => `${p?.host_id || ""}::${fold(p?.title)}`;

/**
 * Titres descriptifs uniques pour un ensemble d'annonces. Deux logements d'une même résidence
 * aux mêmes chiffres sont départagés par un équipement que l'un a et l'autre non (terrasse,
 * jardin…), puis, en dernier recours, par la capacité.
 * @returns {Map<string, string>} id → titre
 */
export function listingHeadlines(listings, lang = "fr") {
  const out = new Map();
  const groups = new Map();
  for (const p of listings || []) {
    const h = listingHeadline(p, lang);
    const k = `${residenceKey(p)}::${h}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.set(group[0].id, listingHeadline(group[0], lang));
      continue;
    }
    const all = group.map((p) => extrasOf(p, lang));
    group.forEach((p, i) => {
      const own = all[i];
      // Un équipement absent d'au moins un autre logement du groupe.
      const pick = own.find((x) => all.some((o, j) => j !== i && !o.includes(x)));
      out.set(p.id, listingHeadline(p, lang, pick ? [pick] : []));
    });
  }
  return out;
}

/** Prix par personne et par nuit à pleine capacité, arrondi (0 si inconnu). */
export function pricePerPerson(p) {
  const price = Number(p?.price_per_night) || 0;
  const guests = Number(p?.max_guests) || 0;
  if (!price || guests < 2) return 0;
  const v = price / guests;
  return v >= 10000 ? Math.round(v / 1000) * 1000 : Math.round(v / 500) * 500;
}

/** Public visé, d'après la capacité et le nombre de chambres. */
export function idealFor(p, lang = "fr") {
  const en = lang === "en";
  const g = Number(p?.max_guests) || 0;
  if (!g) return "";
  if (g <= 2) return en ? "A couple or a solo traveller" : "Un couple ou un voyageur seul";
  if (g <= 4) return en ? "A couple, a small family or friends" : "Un couple, une petite famille ou des amis";
  if (g <= 10) return en ? `A family or a group of friends (up to ${g})` : `Une famille ou un groupe d'amis (jusqu'à ${g})`;
  if (g <= 15) return en ? `A large family or a group (up to ${g})` : `Une grande famille ou un groupe (jusqu'à ${g})`;
  return en
    ? `A large group of up to ${g}: birthdays, weekends with friends, events`
    : `Un grand groupe, jusqu'à ${g} personnes : anniversaire, week-end entre amis, événement`;
}

/** Autres logements de la même résidence (même hôte, même nom), du plus petit au plus grand. */
export function sameResidence(p, listings) {
  const key = residenceKey(p);
  return (listings || [])
    .filter((o) => o.id !== p.id && residenceKey(o) === key)
    .sort((a, b) => (Number(a.max_guests) || 0) - (Number(b.max_guests) || 0) || (Number(a.price_per_night) || 0) - (Number(b.price_per_night) || 0));
}

/**
 * Ce qui distingue un logement des autres de sa résidence : « le plus grand des 20 logements »,
 * « le seul avec salle de sport », « le moins cher pour 15 voyageurs »… (vide hors résidence).
 * @param {any[]} siblings autres logements de la même résidence (cf. sameResidence)
 * @returns {string[]}
 */
export function residencePosition(p, siblings, lang = "fr") {
  const en = lang === "en";
  const others = siblings || [];
  if (!others.length) return [];
  const n = others.length + 1;
  const g = Number(p?.max_guests) || 0;
  const price = Number(p?.price_per_night) || 0;
  const out = [];
  const og = others.map((o) => Number(o.max_guests) || 0);
  const op = others.map((o) => Number(o.price_per_night) || 0).filter(Boolean);
  if (g && og.every((x) => x < g)) out.push(en ? `the largest of the ${n} places` : `le plus grand des ${n} logements`);
  else if (g && og.every((x) => x > g)) out.push(en ? `the smallest of the ${n} places` : `le plus petit des ${n} logements`);
  if (price && op.length && op.every((x) => x > price)) out.push(en ? "the most affordable" : "le moins cher");
  else if (price && g) {
    const same = others.filter((o) => (Number(o.max_guests) || 0) === g && Number(o.price_per_night) > 0);
    if (same.length && same.every((o) => Number(o.price_per_night) > price))
      out.push(en ? `the most affordable for ${g} guests` : `le moins cher pour ${g} voyageurs`);
  }
  // Atouts que n'a aucun autre logement de la résidence.
  const mine = [...listingFeatures(p, lang), ...extrasOf(p, lang)];
  const theirs = new Set(others.flatMap((o) => [...listingFeatures(o, lang), ...extrasOf(o, lang)]));
  const only = mine.filter((x) => !theirs.has(x) && !/equipment|equipement|équipement/.test(x));
  if (only.length) {
    const withWord = (x) => (/^(au|en|pres|près|vue|on |by |near|lagoon view)/.test(x) ? x : `${en ? "with" : "avec"} ${x}`);
    out.push(en ? `the only one ${joinFr(only.map(withWord), en)}` : `le seul ${joinFr(only.map(withWord), en)}`);
  }
  return out;
}

const GROUP_BUCKETS = [
  { min: 1, max: 2, fr: "Pour 2 personnes", en: "For 2 people" },
  { min: 3, max: 8, fr: "De 3 à 8 personnes", en: "3 to 8 people" },
  { min: 9, max: 15, fr: "De 9 à 15 personnes", en: "9 to 15 people" },
  { min: 16, max: Infinity, fr: "16 personnes et plus", en: "16 people and more" },
];

/**
 * Logements d'une ville rangés par taille de groupe (seulement les tranches non vides).
 * @returns {{ label: string, min: number, max: number, count: number, minPrice: number, minPerPerson: number, listings: any[] }[]}
 */
export function groupSizeBuckets(listings, lang = "fr") {
  const rows = (listings || []).filter((p) => Number(p.max_guests) > 0 && Number(p.price_per_night) > 0);
  return GROUP_BUCKETS.map((b) => {
    const inB = rows
      .filter((p) => p.max_guests >= b.min && p.max_guests <= b.max)
      .sort((a, c) => a.price_per_night - c.price_per_night);
    const pp = inB.map(pricePerPerson).filter(Boolean);
    return {
      label: lang === "en" ? b.en : b.fr,
      min: b.min,
      max: b.max,
      count: inB.length,
      minPrice: inB.length ? inB[0].price_per_night : 0,
      minPerPerson: pp.length ? Math.min(...pp) : 0,
      listings: inB,
    };
  }).filter((b) => b.count > 0);
}
