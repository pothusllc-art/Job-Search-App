import { normalizeText, parseQuery, type ParsedQuery, type Term } from './parser';

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One pattern word; an attached `*` matches any run of non-space characters. */
const wordSource = (word: string) => word.split('*').map(escapeRegex).join('\\S*');

/**
 * Regular-expression source for a title pattern, to run against a normalised title.
 * Uses only syntax shared by JavaScript and Postgres (`~`), so the same string can
 * be sent to the database.
 */
export function patternToRegexSource(parts: string[]): string {
  let body = '';
  let gap = false; // a standalone * since the previous word
  let first = true;
  for (const part of parts) {
    if (part === '*') {
      gap = true;
      continue;
    }
    if (!first) body += gap ? '(?:\\s+\\S+)*\\s+' : '\\s+';
    body += wordSource(part);
    first = false;
    gap = false;
  }
  return `(?:^|\\s)${body}(?:\\s|$)`;
}

function termMatches(term: Term, title: string, text: string): boolean {
  switch (term.kind) {
    case 'pattern':
      return new RegExp(patternToRegexSource(term.parts)).test(title);
    case 'word':
    case 'phrase': {
      const re = new RegExp(`(?:^|\\s)${escapeRegex(term.value).replace(/ /g, '\\s+')}(?:\\s|$)`);
      return re.test(title) || re.test(text);
    }
  }
}

export interface Searchable {
  title: string;
  /** Description or other body text; optional. */
  text?: string;
}

/** True when the job satisfies the parsed query. An empty query matches everything. */
export function matchesQuery(query: ParsedQuery, job: Searchable): boolean {
  const title = normalizeText(job.title);
  const text = normalizeText(job.text ?? '');
  // Exclusions look at the title only: "-senior" should not drop every job whose
  // description happens to mention senior colleagues.
  if (query.exclude.some((t) => termMatches(t, title, ''))) return false;
  if (query.alternatives.length === 0) return true;
  return query.alternatives.some((alt) => alt.every((t) => termMatches(t, title, text)));
}

/** Convenience: parse and match in one call. */
export function search<T extends Searchable>(queryText: string, jobs: T[]): T[] {
  const query = parseQuery(queryText);
  return jobs.filter((job) => matchesQuery(query, job));
}
