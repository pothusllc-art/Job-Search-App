import { discover, parsePreferences, rank } from "@/lib/agents";
import { companyName, getJobs } from "@/lib/jobs";

export async function POST(request: Request) {
  const preferences = parsePreferences(await request.json().catch(() => null));
  if (!preferences) return Response.json({ error: "Invalid preferences" }, { status: 400 });
  const { jobs, boards } = await getJobs();
  const { candidates, mode } = await discover(jobs, preferences);
  const ranked = rank(candidates, preferences.skills);
  return Response.json({
    mode, boards, totalJobs: jobs.length, matchCount: ranked.length,
    results: ranked.slice(0, 50).map(({ job, matched, exact }) => ({
      id: `${job.source}:${job.company}:${job.sourceJobId}`,
      company: companyName(job.source, job.company),
      title: job.title, locations: job.locations, workplaceType: job.workplaceType,
      salary: job.salary, department: job.department, postedAt: job.postedAt,
      source: job.source, url: job.url, matched, exact,
    })),
  });
}
