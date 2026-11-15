import { describe, expect, it } from 'vitest';
import { fetchWorkdayJobs, findUsFacet, mapWorkdayPosting, parsePostedOn, parseWorkdayBoard } from './workday';

const BOARD = 'acme/wd5/AcmeCareers';
const now = new Date('2026-11-15T18:00:00Z');

describe('parseWorkdayBoard', () => {
  it('splits tenant, server and site', () => {
    expect(parseWorkdayBoard('nvidia/WD5/NVIDIAExternalCareerSite')).toEqual({
      tenant: 'nvidia',
      server: 'wd5',
      site: 'NVIDIAExternalCareerSite',
    });
  });

  it.each(['acme', 'acme/wd5', 'acme/x5/Site', 'acme/wd5/Site/extra', 'a.b/wd5/Site', 'acme/wd5/Si te', 'evil.com#/wd1/S'])(
    'rejects %s',
    (id) => {
      expect(() => parseWorkdayBoard(id)).toThrow();
    },
  );
});

describe('parsePostedOn', () => {
  it.each([
    ['Posted Today', '2026-11-15'],
    ['Posted Yesterday', '2026-11-14'],
    ['Posted 9 Days Ago', '2026-11-06'],
    ['Posted 30+ Days Ago', '2026-10-16'],
  ])('%s -> %s', (text, expected) => {
    expect(parsePostedOn(text, now)?.toISOString().slice(0, 10)).toBe(expected);
  });

  it('returns null for unknown text', () => {
    expect(parsePostedOn(undefined, now)).toBeNull();
    expect(parsePostedOn('Recently', now)).toBeNull();
  });
});

describe('findUsFacet', () => {
  it('finds the US value in nested facets, whatever the facet is called', () => {
    const facets = [
      { facetParameter: 'jobFamilyGroup', values: [{ descriptor: 'Engineering', id: 'e1' }] },
      {
        facetParameter: 'locationMainGroup',
        values: [
          {
            facetParameter: 'locationHierarchy1',
            descriptor: 'Locations',
            values: [
              { descriptor: 'Canada', id: 'ca' },
              { descriptor: 'United States of America', id: 'us' },
            ],
          },
        ],
      },
    ];
    expect(findUsFacet(facets)).toEqual({ parameter: 'locationHierarchy1', id: 'us' });
  });

  it('returns null when there is none', () => {
    expect(findUsFacet([{ facetParameter: 'x', values: [{ descriptor: 'United States Sales', id: '1' }] }])).toBeNull();
    expect(findUsFacet(undefined)).toBeNull();
  });
});

describe('mapWorkdayPosting', () => {
  const board = parseWorkdayBoard(BOARD);
  const posting = {
    title: ' DevOps Engineering Manager ',
    externalPath: '/job/US-CA-Santa-Clara/DevOps-Engineering-Manager_JR100',
    locationsText: 'US, CA, Santa Clara',
    postedOn: 'Posted 9 Days Ago',
    bulletFields: ['JR100'],
  };

  it('maps a posting', () => {
    expect(mapWorkdayPosting(BOARD, board, posting, { allUs: false, now })).toMatchObject({
      source: 'workday',
      company: BOARD,
      sourceJobId: 'JR100',
      title: 'DevOps Engineering Manager',
      locations: ['US, CA, Santa Clara'],
      usStatus: 'us',
      url: 'https://acme.wd5.myworkdayjobs.com/AcmeCareers/job/US-CA-Santa-Clara/DevOps-Engineering-Manager_JR100',
    });
  });

  it('falls back to the id in the path, and cannot classify "3 Locations"', () => {
    const job = mapWorkdayPosting(
      BOARD,
      board,
      { ...posting, bulletFields: undefined, locationsText: '3 Locations' },
      { allUs: false, now },
    );
    expect(job?.sourceJobId).toBe('JR100');
    expect(job?.usStatus).toBe('unknown');
    expect(mapWorkdayPosting(BOARD, board, { ...posting, locationsText: '3 Locations' }, { allUs: true })?.usStatus).toBe('us');
  });

  it('skips postings without a title or path', () => {
    expect(mapWorkdayPosting(BOARD, board, { title: 'X' }, { allUs: true })).toBeNull();
  });
});

describe('fetchWorkdayJobs', () => {
  /** A fake careers site with `count` US jobs and a US facet. */
  function fakeSite(count: number, { usFacet = true } = {}) {
    const calls: { url: string; body?: { offset: number; appliedFacets: Record<string, string[]> } }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      if (init?.method !== 'POST') {
        calls.push({ url });
        return Response.json({
          jobPostingInfo: { jobDescription: '<p>Run the <b>platform</b>.</p>', location: 'Austin, TX', remoteType: 'Remote' },
        });
      }
      const body = JSON.parse(String(init.body));
      calls.push({ url, body });
      const postings = Array.from({ length: Math.max(0, Math.min(20, count - body.offset)) }, (_, i) => ({
        title: `Job ${body.offset + i}`,
        externalPath: `/job/Austin/Job_R${body.offset + i}`,
        locationsText: 'Austin, TX',
        postedOn: 'Posted Today',
        bulletFields: [`R${body.offset + i}`],
      }));
      return Response.json({
        // Like the real site: total only on the first page.
        total: body.offset === 0 ? count : 0,
        jobPostings: postings,
        facets: usFacet
          ? [{ facetParameter: 'locationCountry', values: [{ descriptor: 'United States of America', id: 'US1' }] }]
          : [],
      });
    }) as unknown as typeof fetch;
    return { fetchImpl, calls };
  }

  it('applies the US facet and pages through every job', async () => {
    const { fetchImpl, calls } = fakeSite(45);
    const jobs = await fetchWorkdayJobs(BOARD, fetchImpl, { now });
    expect(jobs).toHaveLength(45);
    expect(new Set(jobs.map((j) => j.sourceJobId)).size).toBe(45);
    expect(jobs.every((j) => j.usStatus === 'us')).toBe(true);
    expect(calls[0]!.url).toBe('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/AcmeCareers/jobs');
    // discovery call, then filtered pages at 0, 20, 40
    expect(calls.map((c) => c.body!.offset)).toEqual([0, 0, 20, 40]);
    expect(calls.slice(1).every((c) => c.body!.appliedFacets.locationCountry?.[0] === 'US1')).toBe(true);
  });

  it('works without a US facet and respects maxJobs', async () => {
    const { fetchImpl, calls } = fakeSite(100, { usFacet: false });
    const jobs = await fetchWorkdayJobs(BOARD, fetchImpl, { maxJobs: 30, now });
    expect(jobs).toHaveLength(30);
    expect(calls).toHaveLength(2);
  });

  it('fetches descriptions when asked', async () => {
    const { fetchImpl, calls } = fakeSite(2);
    const jobs = await fetchWorkdayJobs(BOARD, fetchImpl, { withDescriptions: true, now });
    expect(jobs[0]).toMatchObject({ descriptionText: 'Run the platform.', workplaceType: 'remote' });
    expect(calls.at(-1)!.url).toBe('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/AcmeCareers/job/Austin/Job_R1');
  });

  it('throws on a failed response', async () => {
    const fetchImpl = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    await expect(fetchWorkdayJobs(BOARD, fetchImpl)).rejects.toThrow('HTTP 404');
  });
});
