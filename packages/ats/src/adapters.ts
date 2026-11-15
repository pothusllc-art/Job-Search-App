import type { AtsSource, NormalizedJob, SalaryRange } from '@jobapp/core';
import { fetchWorkdayJobs } from './workday';
import { classifyLocation, combineUsStatus, htmlToText, toWorkplaceType, uniqueNonEmpty } from './util';

/* The feed types list only the fields we read. Everything is optional because feeds vary by company. */

interface GreenhouseJob {
  id: number;
  title?: string;
  absolute_url?: string;
  location?: { name?: string } | null;
  content?: string;
  first_published?: string | null;
  updated_at?: string | null;
  departments?: { name?: string }[];
}

interface LeverJob {
  id: string;
  text?: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  country?: string | null;
  workplaceType?: string | null;
  descriptionPlain?: string;
  additionalPlain?: string;
  lists?: { text?: string; content?: string }[];
  categories?: { location?: string; allLocations?: string[]; team?: string; department?: string };
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string } | null;
}

interface AshbyAddress {
  postalAddress?: { addressCountry?: string };
}
interface AshbyJob {
  id: string;
  title?: string;
  department?: string | null;
  location?: string | null;
  address?: AshbyAddress | null;
  secondaryLocations?: { location?: string; address?: AshbyAddress | null }[];
  isListed?: boolean;
  workplaceType?: string | null;
  isRemote?: boolean | null;
  publishedAt?: string | null;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  compensation?: {
    summaryComponents?: {
      compensationType?: string;
      interval?: string;
      currencyCode?: string | null;
      minValue?: number | null;
      maxValue?: number | null;
    }[];
  } | null;
}

const toDate = (value: string | number | null | undefined): Date | null => {
  if (value === null || value === undefined) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const toInterval = (value: string | null | undefined): SalaryRange['interval'] => {
  const v = (value ?? '').toLowerCase();
  if (v.includes('year') || v.includes('annual')) return 'year';
  if (v.includes('month')) return 'month';
  if (v.includes('hour')) return 'hour';
  return 'other';
};

export function mapGreenhouse(company: string, feed: unknown): NormalizedJob[] {
  const jobs = (feed as { jobs?: GreenhouseJob[] })?.jobs ?? [];
  return jobs.map((job) => {
    // Greenhouse puts several cities in one string, separated by ; or |.
    const locations = uniqueNonEmpty((job.location?.name ?? '').split(/[;|]/));
    const url = job.absolute_url ?? '';
    return {
      source: 'greenhouse',
      company,
      sourceJobId: String(job.id),
      title: (job.title ?? '').trim(),
      locations,
      usStatus: combineUsStatus(locations.map((l) => classifyLocation(l))),
      workplaceType: toWorkplaceType(null, locations),
      department: job.departments?.[0]?.name?.trim() || null,
      // `content` is HTML with its tags entity-escaped, so htmlToText runs twice.
      descriptionText: htmlToText(htmlToText(job.content ?? '')),
      url,
      applyUrl: url,
      postedAt: toDate(job.first_published ?? job.updated_at),
      salary: null,
    };
  });
}

export function mapLever(company: string, feed: unknown): NormalizedJob[] {
  const jobs = Array.isArray(feed) ? (feed as LeverJob[]) : [];
  return jobs.map((job) => {
    const locations = uniqueNonEmpty([job.categories?.location, ...(job.categories?.allLocations ?? [])]);
    const lists = (job.lists ?? []).map((l) => `${l.text ?? ''}\n${htmlToText(l.content ?? '')}`);
    const range = job.salaryRange;
    const url = job.hostedUrl ?? '';
    return {
      source: 'lever',
      company,
      sourceJobId: job.id,
      title: (job.text ?? '').trim(),
      locations,
      // `country` describes the primary location only, so use it for that one.
      usStatus: combineUsStatus(
        locations.map((l, i) => classifyLocation(l, i === 0 ? job.country : undefined)),
      ),
      workplaceType: toWorkplaceType(job.workplaceType, locations),
      department: job.categories?.team?.trim() || job.categories?.department?.trim() || null,
      descriptionText: [job.descriptionPlain, ...lists, job.additionalPlain]
        .map((s) => s?.trim())
        .filter(Boolean)
        .join('\n\n'),
      url,
      applyUrl: job.applyUrl ?? url,
      postedAt: toDate(job.createdAt),
      salary:
        range && (range.min != null || range.max != null)
          ? {
              min: range.min ?? null,
              max: range.max ?? null,
              currency: range.currency ?? 'USD',
              interval: toInterval(range.interval),
            }
          : null,
    };
  });
}

export function mapAshby(company: string, feed: unknown): NormalizedJob[] {
  const jobs = (feed as { jobs?: AshbyJob[] })?.jobs ?? [];
  return jobs
    .filter((job) => job.isListed !== false)
    .map((job) => {
      const places = [
        { location: job.location ?? '', address: job.address },
        ...(job.secondaryLocations ?? []).map((s) => ({ location: s.location ?? '', address: s.address })),
      ].filter((p) => p.location.trim());
      const locations = uniqueNonEmpty(places.map((p) => p.location));
      const pay = job.compensation?.summaryComponents?.find(
        (c) => c.compensationType === 'Salary' && (c.minValue != null || c.maxValue != null),
      );
      const url = job.jobUrl ?? '';
      return {
        source: 'ashby',
        company,
        sourceJobId: job.id,
        title: (job.title ?? '').trim(),
        locations,
        usStatus: combineUsStatus(
          places.map((p) => classifyLocation(p.location, p.address?.postalAddress?.addressCountry)),
        ),
        workplaceType: toWorkplaceType(job.workplaceType, locations) ?? (job.isRemote ? 'remote' : null),
        department: job.department?.trim() || null,
        descriptionText: job.descriptionPlain?.trim() || htmlToText(job.descriptionHtml ?? ''),
        url,
        applyUrl: job.applyUrl ?? url,
        postedAt: toDate(job.publishedAt),
        salary: pay
          ? {
              min: pay.minValue ?? null,
              max: pay.maxValue ?? null,
              currency: pay.currencyCode ?? 'USD',
              interval: toInterval(pay.interval),
            }
          : null,
      };
    });
}

interface Adapter {
  feedUrl: (company: string) => string;
  map: (company: string, feed: unknown) => NormalizedJob[];
}

export type FeedSource = Exclude<AtsSource, 'workday'>;

/** Sources with one public feed address per company. Workday is handled in workday.ts. */
export const adapters: Record<FeedSource, Adapter> = {
  greenhouse: {
    feedUrl: (c) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(c)}/jobs?content=true`,
    map: mapGreenhouse,
  },
  lever: {
    feedUrl: (c) => `https://api.lever.co/v0/postings/${encodeURIComponent(c)}?mode=json`,
    map: mapLever,
  },
  ashby: {
    feedUrl: (c) =>
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(c)}?includeCompensation=true`,
    map: mapAshby,
  },
};

export class FeedError extends Error {
  constructor(
    readonly source: AtsSource,
    readonly company: string,
    readonly status: number,
  ) {
    super(`${source}:${company} feed returned HTTP ${status}`);
  }
}

/** Fetch and normalise every open job on one company's board. */
export async function fetchJobs(
  source: AtsSource,
  company: string,
  fetchImpl: typeof fetch = fetch,
): Promise<NormalizedJob[]> {
  if (source === 'workday') return fetchWorkdayJobs(company, fetchImpl);
  const adapter = adapters[source];
  const response = await fetchImpl(adapter.feedUrl(company), {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new FeedError(source, company, response.status);
  return adapter.map(company, await response.json()).filter((job) => job.title && job.sourceJobId);
}
