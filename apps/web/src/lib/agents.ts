import type { NormalizedJob } from "@jobapp/core";
import { similarities } from "./embeddings";

export interface Preferences {
  role: string;
  skills: string;
  location: string;
  workplace: string;
}

export function parsePreferences(input: unknown): Preferences | null {
  if (!input || typeof input !== "object") return null;
  const { role, skills = "", location = "", workplace = "" } = input as Preferences;
  if ([role, skills, location, workplace].some(value => typeof value !== "string")) return null;
  if (!role.trim() || role.length > 100 || skills.length > 300 || location.length > 100 ||
      !["", "remote", "hybrid", "onsite"].includes(workplace)) return null;
  return { role: role.trim(), skills, location: location.trim(), workplace };
}

function contains(term: string) {
  const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${literal}(?![a-z0-9])`, "i");
}

const recent = (job: NormalizedJob) => job.postedAt?.getTime() ?? 0;

// Discovery agent uses the same public index for every set of hard filters.
export async function discover(jobs: NormalizedJob[], p: Preferences, compare = similarities) {
  const location = contains(p.location);
  const eligible = jobs.filter(job => job.usStatus === "us" && /^https?:\/\//i.test(job.url) &&
    (!p.workplace || job.workplaceType === p.workplace) &&
    (!p.location || job.locations.some(place => location.test(place))));
  let scores: Map<string, number> | undefined;
  if (eligible.length) {
    try {
      scores = await compare(p.role, [...new Set(jobs.map(job => job.title))]);
    } catch {
      console.warn("Job title model unavailable. Using keyword matching.");
    }
  }
  const words = p.role.split(/\s+/).map(contains);
  const candidates = eligible.flatMap(job => {
    const exact = words.every(word => word.test(job.title));
    const similarity = scores?.get(job.title) ?? 0;
    if (!exact && similarity < 0.55) return [];
    return [{ job, exact, relevance: exact ? Math.max(0.85, similarity) : similarity }];
  });
  return { candidates, mode: !eligible.length ? "empty" : scores ? "semantic" : "keyword" };
}

// Ranking agent rewards explicit skill evidence and breaks ties by recency.
export function rank(candidates: Awaited<ReturnType<typeof discover>>["candidates"], skills: string) {
  const terms = [...new Set(skills.toLowerCase().split(",").map(s => s.trim()).filter(Boolean))]
    .map(label => ({ label, pattern: contains(label) }));
  const seen = new Set<string>();
  return candidates.map(({ job, exact, relevance }) => {
    const evidence = job.title + " " + job.descriptionText;
    const matched = terms.filter(t => t.pattern.test(evidence)).map(t => t.label);
    const score = relevance + 0.35 * matched.length / Math.max(terms.length, 1);
    return { job, score, matched, exact };
  }).sort((a, b) => b.score - a.score || recent(b.job) - recent(a.job))
    .filter(({ job }) => {
      if (seen.has(job.url)) return false;
      seen.add(job.url);
      return true;
    });
}
