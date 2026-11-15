import { describe, expect, it } from 'vitest';
import { matchesQuery, patternToRegexSource, search } from './match';
import { normalizeText, parseQuery } from './parser';

const titles = [
  'DevOps Manager',
  'DevOps Engineering Manager',
  'Senior DevOps Platform Manager',
  'DevOps Engineer',
  'Manager, DevOps',
  'Product Manager',
  'Development Manager',
  'Site Reliability Engineer',
  'SRE Team Lead',
  'Senior Software Engineer (C++)',
].map((title) => ({ title }));

const found = (q: string) => search(q, titles).map((j) => j.title);

describe('parseQuery', () => {
  it('turns a run with * into one ordered pattern', () => {
    expect(parseQuery('devops * manager')).toEqual({
      alternatives: [[{ kind: 'pattern', parts: ['devops', '*', 'manager'] }]],
      exclude: [],
    });
  });

  it('treats words without * as separate keywords', () => {
    expect(parseQuery('DevOps Manager').alternatives).toEqual([
      [
        { kind: 'word', value: 'devops' },
        { kind: 'word', value: 'manager' },
      ],
    ]);
  });

  it('parses phrases, OR and exclusions', () => {
    expect(parseQuery('"site reliability" OR sre -senior -"team lead"')).toEqual({
      alternatives: [[{ kind: 'phrase', value: 'site reliability' }], [{ kind: 'word', value: 'sre' }]],
      exclude: [
        { kind: 'word', value: 'senior' },
        { kind: 'phrase', value: 'team lead' },
      ],
    });
  });

  it('only treats upper-case OR as an operator', () => {
    expect(parseQuery('devops or sre').alternatives[0]).toHaveLength(3);
  });

  it('drops leading and trailing standalone stars', () => {
    expect(parseQuery('* devops *').alternatives).toEqual([[{ kind: 'word', value: 'devops' }]]);
    expect(parseQuery('*').alternatives).toEqual([]);
  });

  it('handles empty and operator-only input', () => {
    expect(parseQuery('')).toEqual({ alternatives: [], exclude: [] });
    expect(parseQuery('OR OR')).toEqual({ alternatives: [], exclude: [] });
    expect(parseQuery('- "')).toEqual({ alternatives: [], exclude: [] });
  });
});

describe('wildcard matching', () => {
  it('devops * manager matches zero or more words in between, in order', () => {
    expect(found('devops * manager')).toEqual([
      'DevOps Manager',
      'DevOps Engineering Manager',
      'Senior DevOps Platform Manager',
    ]);
  });

  it('a * attached to a word matches within the word', () => {
    expect(found('dev* manager')).toEqual(
      expect.arrayContaining(['DevOps Manager', 'Development Manager']),
    );
    expect(found('dev* manager')).not.toContain('DevOps Engineering Manager');
    expect(found('*manager')).toEqual(
      expect.arrayContaining(['DevOps Manager', 'Product Manager', 'Manager, DevOps']),
    );
  });

  it('does not match partial words without a *', () => {
    expect(found('dev')).toEqual([]);
    expect(found('manage')).toEqual([]);
  });

  it('is case-insensitive and ignores punctuation', () => {
    expect(found('DEVOPS * MANAGER')).toHaveLength(3);
    expect(found('c++')).toEqual(['Senior Software Engineer (C++)']);
  });

  it('escapes regex characters in words', () => {
    expect(() => found('c++ * (engineer')).not.toThrow();
    expect(patternToRegexSource(['c++', '*', 'dev'])).toContain('c\\+\\+');
  });
});

describe('operators', () => {
  it('excludes with -', () => {
    expect(found('devops * manager -senior')).toEqual(['DevOps Manager', 'DevOps Engineering Manager']);
  });

  it('exclusions apply to the title, not the description', () => {
    const job = { title: 'DevOps Manager', text: 'Work with senior leaders.' };
    expect(matchesQuery(parseQuery('devops -senior'), job)).toBe(true);
  });

  it('OR combines whole alternatives', () => {
    expect(found('devops * manager OR sre * lead -senior')).toEqual([
      'DevOps Manager',
      'DevOps Engineering Manager',
      'SRE Team Lead',
    ]);
  });

  it('phrases need adjacent words in order', () => {
    expect(found('"devops manager"')).toEqual(['DevOps Manager']);
  });

  it('keywords match in any order, and in the description', () => {
    expect(found('manager devops')).toContain('Manager, DevOps');
    const job = { title: 'Platform Lead', text: 'You will run Kubernetes clusters.' };
    expect(matchesQuery(parseQuery('kubernetes'), job)).toBe(true);
    // patterns look at the title only
    expect(matchesQuery(parseQuery('kube*'), job)).toBe(false);
  });

  it('an empty query matches everything', () => {
    expect(found('')).toHaveLength(titles.length);
  });
});

describe('normalizeText', () => {
  it('lower-cases and strips punctuation', () => {
    expect(normalizeText('Sr. Manager, DevOps/SRE (Remote)')).toBe('sr manager devops sre remote');
  });
});
