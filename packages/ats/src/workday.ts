/**
 * Workday job source.
 *
 * Workday has no published feed. Each company's careers site talks to an
 * internal JSON endpoint, which this adapter reads:
 *
 *   POST https://{tenant}.{wdN}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
 *   GET  https://{tenant}.{wdN}.myworkdayjobs.com/wday/cxs/{tenant}/{site}{externalPath}
 *
 * It is undocumented and can change without notice. The list returns 20 jobs a
 * page with no description; descriptions need one more request per job.
 *
 * A board is identified as "tenant/wdN/site", e.g. "nvidia/wd5/NVIDIAExternalCareerSite".
 */
import type { NormalizedJob } from '@jobapp/core';
import { classifyLocation, htmlToText } from './util';

const PAGE_SIZE = 20; // Workday rejects larger pages.

export interface WorkdayBoard {
  tenant: string;
  server: string;
  site: string;
}

export function parseWorkdayBoard(id: string): WorkdayBoard {
  const [tenant, server, site, ...rest] = id.split('/');
  if (
    rest.length > 0 ||
    !tenant || !/^[a-z0-9_-]+$/i.test(tenant) ||
    !server || !/^wd\d+$/i.test(server) ||
    !site || !/^[\w-]+$/.test(site)
  ) {
    throw new Error(`Workday board must look like "tenant/wd5/SiteName"; got "${id}"`);
  }
  return { tenant, server: server.toLowerCase(), site };
}

const siteUrl = (b: WorkdayBoard) => `https://${b.tenant}.${b.server}.myworkdayjobs.com/${b.site}`;
const apiUrl = (b: WorkdayBoard) =>
  `https://${b.tenant}.${b.server}.myworkdayjobs.com/wday/cxs/${b.tenant}/${b.site}`;

interface WorkdayPosting {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
}

interface WorkdayFacet {
  facetParameter?: string;
  descriptor?: string;
  id?: string;
  values?: WorkdayFacet[];
}

interface WorkdayListResponse {
  total?: number;
  jobPostings?: WorkdayPosting[];
  facets?: WorkdayFacet[];
}

interface WorkdayDetailResponse {
  jobPostingInfo?: {
    jobDescription?: string;
    location?: string;
    additionalLocations?: string[];
    remoteType?: string;
    country?: { descriptor?: string; alpha2Code?: string };
    jobRequisitionLocation?: { country?: { alpha2Code?: string } };
  };
}

/**
 * Find the facet value for the United States, so the site filters for us
 * instead of us paging through every country. Facet names differ per company,
 * so search the whole tree by label.
 */
export function findUsFacet(facets: WorkdayFacet[] | undefined): { parameter: string; id: string } | null {
  for (const facet of facets ?? []) {
    for (const value of facet.values ?? []) {
      if (value.id && facet.facetParameter && /^united states( of america)?$/i.test(value.descriptor?.trim() ?? '')) {
        return { parameter: facet.facetParameter, id: value.id };
      }
    }
    const nested = findUsFacet(facet.values);
    if (nested) return nested;
  }
  return null;
}

/**
 * Workday only gives relative text: "Posted Today", "Posted 9 Days Ago",
 * "Posted 30+ Days Ago". The result is approximate; "30+" means at least 30.
 */
export function parsePostedOn(text: string | undefined, now: Date = new Date()): Date | null {
  if (!text) return null;
  const t = text.toLowerCase();
  let days: number | null = null;
  if (t.includes('today')) days = 0;
  else if (t.includes('yesterday')) days = 1;
  else {
    const m = /(\d+)\+?\s*day/.exec(t);
    if (m) days = Number(m[1]);
  }
  if (days === null) return null;
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

export function mapWorkdayPosting(
  boardId: string,
  board: WorkdayBoard,
  posting: WorkdayPosting,
  options: { allUs: boolean; now?: Date },
): NormalizedJob | null {
  const path = posting.externalPath;
  const title = posting.title?.trim();
  if (!path || !title) return null;
  // Requisition id when shown, else the id at the end of the path.
  const sourceJobId = posting.bulletFields?.[0]?.trim() || path.split('/').pop()!.split('_').pop()!;
  const location = posting.locationsText?.trim() ?? '';
  // "3 Locations" says nothing about where; only a real place name can be classified.
  const isCount = /^\d+ locations?$/i.test(location);
  const url = `${siteUrl(board)}${path}`;
  return {
    source: 'workday',
    company: boardId,
    sourceJobId,
    title,
    locations: location ? [location] : [],
    usStatus: options.allUs ? 'us' : isCount ? 'unknown' : classifyLocation(location),
    workplaceType: /\bremote\b/i.test(location) ? 'remote' : null,
    department: null,
    descriptionText: '',
    url,
    applyUrl: url,
    postedAt: parsePostedOn(posting.postedOn, options.now),
    salary: null,
  };
}

export interface WorkdayOptions {
  /** Stop after this many jobs. Large employers list thousands. */
  maxJobs?: number;
  /** Fetch each job's description: one extra request per job. */
  withDescriptions?: boolean;
  /** Parallel requests to one site. Keep low; this is someone else's careers site. */
  concurrency?: number;
  now?: Date;
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

export async function fetchWorkdayJobs(
  boardId: string,
  fetchImpl: typeof fetch = fetch,
  options: WorkdayOptions = {},
): Promise<NormalizedJob[]> {
  const board = parseWorkdayBoard(boardId);
  const { maxJobs = 2000, withDescriptions = false, concurrency = 4, now } = options;
  const api = apiUrl(board);

  const list = async (offset: number, appliedFacets: Record<string, string[]>) => {
    const response = await fetchImpl(`${api}/jobs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ appliedFacets, limit: PAGE_SIZE, offset, searchText: '' }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`workday:${boardId} returned HTTP ${response.status}`);
    return (await response.json()) as WorkdayListResponse;
  };

  // First call discovers the facets; if there is a US one, start again filtered.
  let first = await list(0, {});
  const us = findUsFacet(first.facets);
  const facets: Record<string, string[]> = us ? { [us.parameter]: [us.id] } : {};
  if (us) first = await list(0, facets);

  // `total` is only reliable on the first page.
  const total = Math.min(first.total ?? 0, maxJobs);
  const offsets: number[] = [];
  for (let offset = PAGE_SIZE; offset < total; offset += PAGE_SIZE) offsets.push(offset);
  const pages = await inBatches(offsets, concurrency, (offset) => list(offset, facets));

  const seen = new Set<string>();
  const jobs: NormalizedJob[] = [];
  for (const page of [first, ...pages]) {
    for (const posting of page.jobPostings ?? []) {
      const job = mapWorkdayPosting(boardId, board, posting, { allUs: us !== null, now });
      if (!job || seen.has(job.sourceJobId)) continue;
      seen.add(job.sourceJobId);
      jobs.push(job);
    }
  }
  const limited = jobs.slice(0, maxJobs);

  if (withDescriptions) {
    await inBatches(limited, concurrency, async (job) => {
      const path = job.url.slice(siteUrl(board).length);
      try {
        const response = await fetchImpl(`${api}${path}`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) return;
        const info = ((await response.json()) as WorkdayDetailResponse).jobPostingInfo;
        if (!info) return;
        job.descriptionText = htmlToText(info.jobDescription ?? '');
        const places = [info.location, ...(info.additionalLocations ?? [])].filter((p): p is string => !!p?.trim());
        if (places.length > 0) job.locations = [...new Set(places.map((p) => p.trim()))];
        if (/remote/i.test(info.remoteType ?? '')) job.workplaceType = 'remote';
        const country = info.country?.alpha2Code ?? info.jobRequisitionLocation?.country?.alpha2Code;
        if (!us && country) job.usStatus = classifyLocation('', country);
      } catch {
        // A failed description leaves the job in place without one.
      }
    });
  }

  return limited;
}
