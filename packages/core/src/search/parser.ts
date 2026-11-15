/**
 * Job search query language.
 *
 *   devops * manager          title pattern: "devops", any words, then "manager"
 *   dev* manager              `*` attached to a word matches any characters in that word
 *   "site reliability"        exact phrase
 *   devops OR sre             alternatives (OR must be upper case, lowest precedence)
 *   -senior  -"team lead"     exclusions (apply to the whole query, title only)
 *
 * Terms next to each other are ANDed. A run of bare words that contains a `*`
 * becomes one ordered title pattern; without a `*`, each word is a keyword.
 */

export type Term =
  | { kind: 'word'; value: string }
  | { kind: 'phrase'; value: string }
  | { kind: 'pattern'; parts: string[] };

export interface ParsedQuery {
  /** OR-alternatives; each alternative is a list of terms that must all match. */
  alternatives: Term[][];
  /** A job matching any of these is rejected. */
  exclude: Term[];
}

/** Lower-case, turn punctuation into spaces, collapse whitespace. Keeps + and # (c++, c#). */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();
}

/** Same as normalizeText but keeps `*` so wildcards survive. */
function normalizeQueryWord(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9+#*]+/g, ' ')
    .replace(/\*+/g, '*')
    .trim();
}

type Token =
  | { type: 'word'; value: string; negated: boolean }
  | { type: 'phrase'; value: string; negated: boolean }
  | { type: 'or' };

function tokenize(query: string): Token[] {
  const tokens: Token[] = [];
  const re = /(-?)"([^"]*)"?|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(query)) !== null) {
    if (m[2] !== undefined) {
      const value = normalizeText(m[2]);
      if (value) tokens.push({ type: 'phrase', value, negated: m[1] === '-' });
      continue;
    }
    const raw = m[3]!;
    if (raw === 'OR') {
      tokens.push({ type: 'or' });
      continue;
    }
    const negated = raw.startsWith('-') && raw.length > 1;
    // A raw word such as "ci/cd" normalises to two words.
    for (const value of normalizeQueryWord(negated ? raw.slice(1) : raw).split(' ')) {
      if (value) tokens.push({ type: 'word', value, negated });
    }
  }
  return tokens;
}

/** Turn a run of bare words into terms: one pattern if any word has a `*`, else keywords. */
function runToTerms(run: string[]): Term[] {
  if (run.length === 0) return [];
  if (!run.some((w) => w.includes('*'))) {
    return run.map((value) => ({ kind: 'word', value }));
  }
  // Leading and trailing standalone stars add nothing: patterns match anywhere in the title.
  let parts = [...run];
  while (parts[0] === '*') parts = parts.slice(1);
  while (parts.at(-1) === '*') parts = parts.slice(0, -1);
  // Collapse repeated standalone stars.
  parts = parts.filter((p, i) => !(p === '*' && parts[i - 1] === '*'));
  if (parts.length === 0) return [];
  if (parts.length === 1 && !parts[0]!.includes('*')) {
    return [{ kind: 'word', value: parts[0]! }];
  }
  return [{ kind: 'pattern', parts }];
}

export function parseQuery(query: string): ParsedQuery {
  const alternatives: Term[][] = [];
  const exclude: Term[] = [];
  let current: Term[] = [];
  let run: string[] = [];

  const flushRun = () => {
    current.push(...runToTerms(run));
    run = [];
  };
  const flushAlternative = () => {
    flushRun();
    if (current.length > 0) alternatives.push(current);
    current = [];
  };

  for (const token of tokenize(query)) {
    if (token.type === 'or') {
      flushAlternative();
    } else if (token.negated) {
      if (token.type === 'phrase') exclude.push({ kind: 'phrase', value: token.value });
      else exclude.push(...runToTerms([token.value]));
    } else if (token.type === 'phrase') {
      flushRun();
      current.push({ kind: 'phrase', value: token.value });
    } else {
      run.push(token.value);
    }
  }
  flushAlternative();
  return { alternatives, exclude };
}
