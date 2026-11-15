/**
 * Local test data source: loads a handful of company boards straight from the
 * live feeds and keeps them in memory. Replaced by the database once ingestion
 * writes to Postgres.
 */
import { fetchJobs } from "@jobapp/ats";
import type { AtsSource, NormalizedJob } from "@jobapp/core";

export const TEST_BOARDS: { source: AtsSource; company: string; name: string }[] = [
  { source: "greenhouse", company: "stripe", name: "Stripe" },
  { source: "lever", company: "palantir", name: "Palantir" },
  { source: "ashby", company: "ramp", name: "Ramp" },
  { source: "workday", company: "nvidia/wd5/NVIDIAExternalCareerSite", name: "NVIDIA" },
  { source: "workday", company: "salesforce/wd12/External_Career_Site", name: "Salesforce" },
  { source: "workday", company: "adobe/wd5/external_experienced", name: "Adobe" },
  { source: "workday", company: "target/wd5/targetcareers", name: "Target" },
];

const NAMES = new Map(TEST_BOARDS.map((b) => [`${b.source}:${b.company}`, b.name]));
export const companyName = (source: AtsSource, company: string) => NAMES.get(`${source}:${company}`) ?? company;

export interface BoardStatus {
  source: AtsSource;
  company: string;
  usJobs: number;
  error: string | null;
}

interface Loaded {
  jobs: NormalizedJob[];
  boards: BoardStatus[];
  loadedAt: number;
}

const MAX_AGE_MS = 30 * 60 * 1000;

// Kept on globalThis so the dev server's hot reload does not refetch every edit.
const store = globalThis as typeof globalThis & { __jobCache?: Promise<Loaded> };

async function load(): Promise<Loaded> {
  const results = await Promise.all(
    TEST_BOARDS.map(async ({ source, company, name }) => {
      try {
        const jobs = (await fetchJobs(source, company)).filter((j) => j.usStatus === "us");
        return { jobs, status: { source, company: name, usJobs: jobs.length, error: null } };
      } catch (error) {
        return {
          jobs: [] as NormalizedJob[],
          status: { source, company: name, usJobs: 0, error: (error as Error).message },
        };
      }
    }),
  );
  return {
    jobs: results.flatMap((r) => r.jobs),
    boards: results.map((r) => r.status),
    loadedAt: Date.now(),
  };
}

export async function getJobs(): Promise<Loaded> {
  const cached = store.__jobCache ? await store.__jobCache : null;
  if (cached && Date.now() - cached.loadedAt < MAX_AGE_MS && cached.jobs.length > 0) return cached;
  store.__jobCache = load();
  return store.__jobCache;
}
