import { describe, expect, it } from 'vitest';
import { FeedError, fetchJobs, mapAshby, mapGreenhouse, mapLever } from './adapters';
import { classifyLocation, htmlToText } from './util';

describe('classifyLocation', () => {
  it.each([
    ['San Francisco, CA', 'us'],
    ['New York City', 'us'],
    ['Remote (US)', 'us'],
    ['Remote - United States', 'us'],
    ['Austin, Texas', 'us'],
    ['Toronto, ON, Canada', 'other'],
    ['Remote (Canada)', 'other'],
    ['London, UK', 'other'],
    ['Singapore, Singapore', 'other'],
    ['Bengaluru', 'other'],
    ['Remote', 'unknown'],
    ['', 'unknown'],
  ])('%s -> %s', (location, expected) => {
    expect(classifyLocation(location)).toBe(expected);
  });

  it('prefers the structured country when given', () => {
    expect(classifyLocation('Georgia', 'GE')).toBe('other');
    expect(classifyLocation('Remote', 'USA')).toBe('us');
  });

  it('does not read "Indiana" style words inside other names as US', () => {
    expect(classifyLocation('Vancouver, BC')).toBe('other');
  });
});

describe('htmlToText', () => {
  it('strips tags, decodes entities and keeps list structure', () => {
    expect(htmlToText('<h2>About</h2><p>Build &amp; ship.</p><ul><li>Go</li><li>C&#43;&#43;</li></ul>')).toBe(
      'About\nBuild & ship.\n- Go\n- C++',
    );
  });
});

describe('mapGreenhouse', () => {
  const feed = {
    jobs: [
      {
        id: 8172510,
        title: ' Abuse Investigator ',
        absolute_url: 'https://example.com/jobs?gh_jid=8172510',
        location: { name: 'Seattle; San Francisco' },
        content: '&lt;h2&gt;Who we are&lt;/h2&gt;&lt;p&gt;We build &amp;amp; ship.&lt;/p&gt;',
        first_published: '2026-09-09T10:50:29-04:00',
        departments: [{ name: 'Security' }],
      },
    ],
  };

  it('maps the fields and unescapes the description', () => {
    const [job] = mapGreenhouse('acme', feed);
    expect(job).toMatchObject({
      source: 'greenhouse',
      company: 'acme',
      sourceJobId: '8172510',
      title: 'Abuse Investigator',
      locations: ['Seattle', 'San Francisco'],
      usStatus: 'us',
      department: 'Security',
      descriptionText: 'Who we are\nWe build & ship.',
      salary: null,
    });
    expect(job?.postedAt?.toISOString()).toBe('2026-09-09T14:50:29.000Z');
  });

  it('returns nothing for an unexpected feed shape', () => {
    expect(mapGreenhouse('acme', null)).toEqual([]);
    expect(mapGreenhouse('acme', {})).toEqual([]);
  });
});

describe('mapLever', () => {
  it('maps locations, country, workplace type and salary', () => {
    const [job] = mapLever('acme', [
      {
        id: 'abc',
        text: 'DevOps Manager',
        hostedUrl: 'https://jobs.lever.co/acme/abc',
        applyUrl: 'https://jobs.lever.co/acme/abc/apply',
        createdAt: 1786469891368,
        country: 'US',
        workplaceType: 'hybrid',
        descriptionPlain: 'Lead the team.',
        lists: [{ text: 'Requirements', content: '<li>5 years</li><li>Kubernetes</li>' }],
        categories: { location: 'Denver, CO', allLocations: ['Denver, CO', 'Remote'], team: 'Infra' },
        salaryRange: { min: 150000, max: 190000, currency: 'USD', interval: 'per-year-salary' },
      },
    ]);
    expect(job).toMatchObject({
      sourceJobId: 'abc',
      locations: ['Denver, CO', 'Remote'],
      usStatus: 'us',
      workplaceType: 'hybrid',
      department: 'Infra',
      applyUrl: 'https://jobs.lever.co/acme/abc/apply',
      salary: { min: 150000, max: 190000, currency: 'USD', interval: 'year' },
    });
    expect(job?.descriptionText).toBe('Lead the team.\n\nRequirements\n- 5 years\n- Kubernetes');
  });

  it('marks a non-US posting', () => {
    const [job] = mapLever('acme', [
      { id: 'x', text: 'Admin', country: 'SG', categories: { location: 'Singapore, Singapore' } },
    ]);
    expect(job?.usStatus).toBe('other');
  });
});

describe('mapAshby', () => {
  const feed = {
    jobs: [
      {
        id: 'j1',
        title: 'Software Engineer',
        department: 'Engineering',
        location: 'Toronto',
        address: { postalAddress: { addressCountry: 'Canada' } },
        secondaryLocations: [
          { location: 'Remote (US)', address: { postalAddress: { addressCountry: 'United States' } } },
        ],
        isListed: true,
        workplaceType: 'Hybrid',
        publishedAt: '2026-04-07T17:12:35.753+00:00',
        jobUrl: 'https://jobs.ashbyhq.com/acme/j1',
        applyUrl: 'https://jobs.ashbyhq.com/acme/j1/application',
        descriptionPlain: 'Build things.',
        compensation: {
          summaryComponents: [
            { compensationType: 'EquityPercentage', interval: 'NONE', minValue: null, maxValue: null },
            { compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'USD', minValue: 211400, maxValue: 290600 },
          ],
        },
      },
      { id: 'j2', title: 'Hidden', isListed: false },
    ],
  };

  it('maps listed jobs, secondary locations and salary', () => {
    const jobs = mapAshby('acme', feed);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      locations: ['Toronto', 'Remote (US)'],
      usStatus: 'us',
      workplaceType: 'hybrid',
      salary: { min: 211400, max: 290600, currency: 'USD', interval: 'year' },
    });
  });
});

describe('fetchJobs', () => {
  it('calls the feed address and maps the result', async () => {
    let called = '';
    const fakeFetch = (async (url: string) => {
      called = url;
      return new Response(JSON.stringify({ jobs: [{ id: 1, title: 'A' }, { id: 2, title: '' }] }));
    }) as unknown as typeof fetch;
    const jobs = await fetchJobs('greenhouse', 'acme inc', fakeFetch);
    expect(called).toBe('https://boards-api.greenhouse.io/v1/boards/acme%20inc/jobs?content=true');
    expect(jobs.map((j) => j.sourceJobId)).toEqual(['1']);
  });

  it('throws FeedError on a failed response', async () => {
    const fakeFetch = (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch;
    await expect(fetchJobs('lever', 'missing', fakeFetch)).rejects.toBeInstanceOf(FeedError);
  });
});
