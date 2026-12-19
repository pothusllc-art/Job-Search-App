import { expect, it } from "vitest";
import type { NormalizedJob } from "@jobapp/core";
import { discover, parsePreferences, rank } from "./agents";

const job: NormalizedJob = {
  source: "ashby", company: "example", sourceJobId: "1",
  title: "Backend Engineer", descriptionText: "Uses C++ and Python.",
  locations: ["Austin, TX"], usStatus: "us", workplaceType: "remote",
  department: null, salary: null, postedAt: null,
  url: "https://example.org/job", applyUrl: "https://example.org/apply",
};
const profile = { role: "Software Engineer", workplace: "remote", location: "TX", skills: "C++, Python, SQL" };

it("validates preferences before requesting feeds", () => {
  for (const invalid of [null, {}, { role: " " }, { ...profile, skills: [] },
    { ...profile, workplace: "unknown" }, { role: "x".repeat(101) }]) {
    expect(parsePreferences(invalid)).toBeNull();
  }
  expect(parsePreferences({ role: " Engineer " })?.role).toBe("Engineer");
});

it("keeps only eligible US listings even with high semantic scores", async () => {
  const { candidates, mode } = await discover([
    job, { ...job, usStatus: "unknown" }, { ...job, workplaceType: "hybrid" },
    { ...job, locations: ["Boston, MA"] }, { ...job, url: "javascript:alert(1)" },
    { ...job, title: "Account Manager" },
  ], profile, async () => new Map([[job.title, 0.75], ["Account Manager", 0.25]]));
  expect(mode).toBe("semantic");
  expect(candidates.map(c => c.job)).toEqual([job]);
});

it("ranks by skill mentions, suppresses duplicate links and avoids partial words", () => {
  const other = { ...job, url: "https://example.org/2", descriptionText: "MySQL" };
  const result = rank([other, job, job].map(item => ({
    job: item, relevance: 0.7, exact: false,
  })), profile.skills);
  expect(result.map(item => item.matched)).toEqual([["c++", "python"], []]);
});

it("keeps literal matches when the model cannot load", async () => {
  const result = await discover([job, { ...job, title: "Software Engineer II" }],
    profile, async () => { throw new Error("offline"); });
  expect(result.mode).toBe("keyword");
  expect(result.candidates.map(c => c.job.title)).toEqual(["Software Engineer II"]);
});

it("skips inference if feeds are unavailable", async () => {
  expect(await discover([], profile)).toEqual({ mode: "empty", candidates: [] });
});
