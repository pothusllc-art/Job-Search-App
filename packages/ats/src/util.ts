import type { UsStatus, WorkplaceType } from '@jobapp/core';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Plain text from HTML: block tags become line breaks, the rest are dropped. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(text)
    .replace(/[ \t ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
  IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina',
  ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
  UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia',
};

// Cities that employers often list without a state.
const US_CITIES = [
  'new york', 'nyc', 'san francisco', 'sf bay area', 'bay area', 'seattle', 'los angeles',
  'chicago', 'boston', 'austin', 'denver', 'atlanta', 'miami', 'dallas', 'houston', 'san diego',
  'san jose', 'portland', 'philadelphia', 'phoenix', 'washington dc', 'washington d c',
  'salt lake city', 'pittsburgh', 'nashville', 'raleigh', 'minneapolis', 'detroit', 'palo alto',
  'mountain view', 'sunnyvale', 'brooklyn',
];

const OTHER_COUNTRIES = [
  'canada', 'united kingdom', 'uk', 'england', 'ireland', 'india', 'germany', 'france', 'spain',
  'netherlands', 'singapore', 'japan', 'australia', 'brazil', 'mexico', 'poland', 'israel',
  'sweden', 'switzerland', 'italy', 'portugal', 'china', 'korea', 'romania', 'argentina',
  'colombia', 'philippines', 'uae', 'emea', 'apac', 'latam', 'europe',
];

const US_COUNTRY = /\b(united states|usa|u\.s\.a?\.?|us|america)\b/i;
const STATE_ABBR = new RegExp(`(?:,\\s*|\\s-\\s*|^)(${Object.keys(US_STATES).join('|')})\\b`);
const STATE_NAME = new RegExp(`\\b(${Object.values(US_STATES).join('|')})\\b`, 'i');
const wordList = (words: string[]) => new RegExp(`\\b(${words.join('|')})\\b`, 'i');
const OTHER_COUNTRY = wordList(OTHER_COUNTRIES);
const US_CITY = wordList(US_CITIES);

/**
 * Classify one location string. `countryHint` is a country code or name from a
 * structured feed field, and wins over the text when present.
 */
export function classifyLocation(location: string, countryHint?: string | null): UsStatus {
  if (countryHint) {
    return /^(us|usa|united states( of america)?)$/i.test(countryHint.trim()) ? 'us' : 'other';
  }
  // Country words first: "Toronto, ON, Canada" and "London, UK" are not US.
  if (US_COUNTRY.test(location)) return 'us';
  if (OTHER_COUNTRY.test(location)) return 'other';
  if (STATE_ABBR.test(location) || STATE_NAME.test(location) || US_CITY.test(location)) return 'us';
  return /\b(remote|anywhere|global|worldwide|distributed)\b/i.test(location) || !location.trim()
    ? 'unknown'
    : 'other';
}

/** A job is `us` if any location is; `unknown` if none is but one is unclear. */
export function combineUsStatus(statuses: UsStatus[]): UsStatus {
  if (statuses.includes('us')) return 'us';
  if (statuses.includes('unknown') || statuses.length === 0) return 'unknown';
  return 'other';
}

export function toWorkplaceType(value: string | null | undefined, locations: string[] = []): WorkplaceType | null {
  const v = (value ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (v === 'remote') return 'remote';
  if (v === 'hybrid') return 'hybrid';
  if (v === 'onsite') return 'onsite';
  if (locations.length > 0 && locations.every((l) => /\bremote\b/i.test(l))) return 'remote';
  return null;
}

export function uniqueNonEmpty(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.map((v) => v?.trim()).filter((v): v is string => !!v))];
}
