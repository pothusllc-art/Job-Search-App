import { matchesQuery, parseQuery } from "@jobapp/core";
import type { NextRequest } from "next/server";
import { companyName, getJobs } from "@/lib/jobs";

const PAGE_SIZE = 50;

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 300);
  const query = parseQuery(q);
  const { jobs, boards } = await getJobs();

  const hits = jobs
    .filter((job) => matchesQuery(query, { title: job.title, text: job.descriptionText }))
    .sort((a, b) => (b.postedAt?.getTime() ?? 0) - (a.postedAt?.getTime() ?? 0));

  return Response.json({
    query: q,
    parsed: query,
    totalJobs: jobs.length,
    matchCount: hits.length,
    boards,
    results: hits.slice(0, PAGE_SIZE).map((job) => ({
      id: `${job.source}:${job.company}:${job.sourceJobId}`,
      title: job.title,
      company: companyName(job.source, job.company),
      source: job.source,
      locations: job.locations,
      workplaceType: job.workplaceType,
      department: job.department,
      url: job.url,
      postedAt: job.postedAt?.toISOString() ?? null,
      salary: job.salary,
    })),
  });
}
