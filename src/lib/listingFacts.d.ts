export type ListingFactsInput = {
  id: string;
  title?: string | null;
  description?: string | null;
  property_type?: string | null;
  bedrooms?: number | null;
  max_guests?: number | null;
  price_per_night?: number | null;
  host_id?: string | null;
  amenities?: unknown[] | null;
  custom_amenities?: unknown[] | null;
  [key: string]: unknown;
};
type Lang = "fr" | "en";
export function isShortListingName(title: string | null | undefined): boolean;
export function listingKind(p: ListingFactsInput, lang?: Lang): string;
export function listingFeatures(p: ListingFactsInput, lang?: Lang): string[];
export function listingHeadline(p: ListingFactsInput, lang?: Lang, extra?: string[]): string;
export function guestsLabel(p: ListingFactsInput, lang?: Lang): string;
export function residenceKey(p: ListingFactsInput): string;
export function listingHeadlines(listings: ListingFactsInput[], lang?: Lang): Map<string, string>;
export function pricePerPerson(p: ListingFactsInput): number;
export function idealFor(p: ListingFactsInput, lang?: Lang): string;
export function sameResidence<T extends ListingFactsInput>(p: ListingFactsInput, listings: T[]): T[];
export function residencePosition(p: ListingFactsInput, siblings: ListingFactsInput[], lang?: Lang): string[];
export function groupSizeBuckets<T extends ListingFactsInput>(
  listings: T[],
  lang?: Lang,
): { label: string; min: number; max: number; count: number; minPrice: number; minPerPerson: number; listings: T[] }[];
export function stayTotal(p: ListingFactsInput, nights: number): { total: number; pct: number };
export function listingStory(p: ListingFactsInput, siblings?: ListingFactsInput[], headlines?: Map<string, string>): string[];
